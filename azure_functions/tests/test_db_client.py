import pytest

from conftest import CHURCH, OTHER_CHURCH, SERMON
from sermon_ingestion import db_client
from sermon_ingestion.db_client import (
    EMBEDDING_DIMENSIONS,
    OwnershipError,
    save_chunks,
    vector_literal,
)

LOCAL_URL = "postgresql://ingest:pw@localhost:5432/myvow"


class FakeCursor:
    def __init__(self, db):
        self.db = db
        self._result = None

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, params=()):
        self.db.statements.append((sql, params))
        if 'FROM "sermons"' in sql:
            assert "FOR UPDATE" in sql
            self._result = self.db.sermon
        elif 'FROM "sermon_jobs"' in sql:
            self._result = (1,) if self.db.has_job else None
        else:
            self._result = None

    def fetchone(self):
        return self._result


class FakeConn:
    def __init__(self, db):
        self.db = db

    def __enter__(self):
        return self

    def __exit__(self, exc_type, *a):
        self.db.outcome = "rollback" if exc_type else "commit"
        return False

    def cursor(self):
        return FakeCursor(self.db)

    def close(self):
        self.db.closed = True


class FakeDb:
    def __init__(self, sermon=(CHURCH, "EMBEDDING", "AUDIO"), has_job=False):
        self.sermon = sermon
        self.has_job = has_job
        self.statements = []
        self.outcome = None
        self.closed = False
        self.urls = []

    def connect(self, url):
        self.urls.append(url)
        return FakeConn(self)

    def inserts(self):
        return [p for s, p in self.statements if s.startswith('INSERT INTO "sermon_chunks"')]


def chunk(ordinal, content="x", width=1024, **over):
    """One passage as the chunker emits it, spans and flags included."""
    row = {
        "ordinal": ordinal,
        "content": content,
        "embedding": [0.0] * width,
        "charStart": ordinal * 10,
        "charEnd": ordinal * 10 + len(content),
        "continuesPrev": ordinal > 0,
        "continuesNext": False,
    }
    row.update(over)
    return row


def chunks(n=2):
    return [chunk(i, f"passage {i}") for i in range(n)]


@pytest.fixture(autouse=True)
def db_url(monkeypatch):
    monkeypatch.setenv("SERMON_INGEST_DATABASE_URL", LOCAL_URL)


def test_replaces_passages_under_the_path_church_in_one_transaction():
    db = FakeDb()
    assert save_chunks(CHURCH, SERMON, chunks(), connect=db.connect) == 2
    assert db.outcome == "commit" and db.closed
    sql = [s for s, _ in db.statements]
    assert sql[0].startswith('SELECT "churchId"')
    assert sql[2].startswith('DELETE FROM "sermon_chunks"')
    rows = db.inserts()
    assert len(rows) == 2
    for i, row in enumerate(rows):
        (
            _id,
            sermon,
            church,
            ordinal,
            content,
            vector,
            char_start,
            char_end,
            continues_prev,
            continues_next,
        ) = row
        assert (sermon, church, ordinal) == (SERMON, CHURCH, i)
        # The span and the flags reach the column: without them a passage can
        # be retrieved but never rejoined to the rest of its argument.
        assert (char_start, char_end) == (i * 10, i * 10 + len(content))
        assert (continues_prev, continues_next) == (i > 0, False)
        assert len(_id) == 36
        assert vector.startswith("[") and vector.count(",") == EMBEDDING_DIMENSIONS - 1


def test_refuses_to_write_under_a_church_that_does_not_own_the_sermon():
    db = FakeDb(sermon=(OTHER_CHURCH, "EMBEDDING", "AUDIO"))
    with pytest.raises(OwnershipError):
        save_chunks(CHURCH, SERMON, chunks(), connect=db.connect)
    assert db.inserts() == []
    assert db.outcome == "rollback"


def test_refuses_a_missing_or_taken_down_sermon():
    for sermon in (None, (CHURCH, "TAKEN_DOWN", "AUDIO"), (CHURCH, "READY", "AUDIO"), (CHURCH, "EMBEDDING", "TEXT")):
        db = FakeDb(sermon=sermon)
        with pytest.raises(OwnershipError):
            save_chunks(CHURCH, SERMON, chunks(), connect=db.connect)
        assert db.inserts() == []


def test_refuses_a_sermon_the_in_app_pipeline_owns():
    db = FakeDb(has_job=True)
    with pytest.raises(OwnershipError):
        save_chunks(CHURCH, SERMON, chunks(), connect=db.connect)
    assert db.inserts() == []
    assert not any(s.startswith("DELETE") for s, _ in db.statements)


def test_validates_before_connecting():
    db = FakeDb()
    bad_sets = [
        [],
        [chunk(1)],
        [chunk(0, "   ")],
        [chunk(0, width=3)],
        [chunk(0, embedding=[float("nan")] + [0.0] * 1023)],
    ]
    for bad in bad_sets:
        with pytest.raises(ValueError):
            save_chunks(CHURCH, SERMON, bad, connect=db.connect)
    assert db.urls == []


def test_vector_literal_is_numbers_only():
    lit = vector_literal([1, 2.5] + [0] * (EMBEDDING_DIMENSIONS - 2))
    assert lit.startswith("[1.0,2.5,0.0")
    with pytest.raises(ValueError):
        vector_literal(["1); DROP TABLE x; --"] + [0] * (EMBEDDING_DIMENSIONS - 1))


def test_requires_tls_off_localhost(monkeypatch):
    monkeypatch.setenv("SERMON_INGEST_DATABASE_URL", "postgresql://u:p@db.example.org:5432/myvow")
    with pytest.raises(RuntimeError) as info:
        db_client.database_url()
    assert "p@" not in str(info.value)
    monkeypatch.setenv("SERMON_INGEST_DATABASE_URL", "postgresql://u:p@db.example.org:5432/myvow?sslmode=disable")
    with pytest.raises(RuntimeError):
        db_client.database_url()
    monkeypatch.setenv("SERMON_INGEST_DATABASE_URL", "postgresql://u:p@db.example.org:5432/myvow?sslmode=verify-full")
    assert db_client.database_url().endswith("verify-full")
    monkeypatch.delenv("SERMON_INGEST_DATABASE_URL")
    with pytest.raises(RuntimeError):
        db_client.database_url()
