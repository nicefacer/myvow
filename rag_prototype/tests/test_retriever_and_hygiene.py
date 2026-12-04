"""Retrieval with Pinecone and the embedder mocked; sermon containment; item 10 hygiene."""
import re
from types import SimpleNamespace

import pytest

from core.config import get_settings
from services import retriever
from services.seed import SEED_VERSES
from tests.conftest import ROOT

VERSES = dict(SEED_VERSES)


class FakeIndex:
    def __init__(self, matches):
        self.matches = matches

    def query(self, **kwargs):
        assert kwargs["include_metadata"] is True
        return SimpleNamespace(matches=self.matches)


@pytest.fixture
def pinecone(rag_env, monkeypatch):
    rag_env.setenv("RAG_PINECONE_API_KEY", "pc-key")
    rag_env.setenv("RAG_PINECONE_INDEX_NAME", "verses")
    get_settings.cache_clear()

    def install(matches):
        index = FakeIndex(matches)
        monkeypatch.setattr(retriever, "_pinecone_client", lambda key: SimpleNamespace(Index=lambda name: index))
        monkeypatch.setattr(
            retriever, "get_embedder", lambda: SimpleNamespace(encode=lambda q: SimpleNamespace(tolist=lambda: [0.1]))
        )

    return install


def match(citation, text):
    return SimpleNamespace(metadata={"citation": citation, "text": text})


def test_index_text_is_replaced_by_corpus_text_and_unknown_verses_dropped(db, pinecone):
    pinecone(
        [
            match("Ephesians 5:25", "Husbands, love your wives, as Christ loved the church"),
            match("Eph 5:25", "duplicate"),
            match("John 3:16", "not in the table"),
            match("Nonsense", "x"),
            match("Proverbs 15:1", "whatever"),
        ]
    )
    ctx = retriever.get_hybrid_context("q", get_settings(), db)
    assert ctx.passages == [("Ephesians 5:25", VERSES["Ephesians 5:25"]), ("Proverbs 15:1", VERSES["Proverbs 15:1"])]
    assert "as Christ loved the church" not in ctx.render()


def test_retrieval_failure_gives_empty_context_and_logs_type_only(db, pinecone, monkeypatch, caplog):
    pinecone([])

    def broken(key):
        raise ConnectionError("secret query text")

    monkeypatch.setattr(retriever, "_pinecone_client", broken)
    ctx = retriever.get_hybrid_context("secret query text", get_settings(), db)
    assert ctx.passages == []
    assert "ConnectionError" in caplog.text
    assert "secret query text" not in caplog.text


def test_without_pinecone_the_seed_set_grounds_answers(db):
    ctx = retriever.get_hybrid_context("q", get_settings(), db)
    assert ctx.passages == list(SEED_VERSES)


def test_the_fallback_offers_only_what_the_table_holds(db):
    from services.db import Verse

    db.delete(db.get(Verse, "Proverbs 15:1"))
    db.commit()
    ctx = retriever.get_hybrid_context("q", get_settings(), db)
    assert "Proverbs 15:1" not in ctx.citations
    assert len(ctx.passages) == len(SEED_VERSES) - 1


def test_the_fallback_shows_the_text_quotes_are_checked_against(db):
    from services.db import Verse

    # Whatever the table holds is what validate_scripture compares with, so
    # it is what the model must be shown.
    row = db.get(Verse, "Proverbs 15:1")
    row.text = row.text + " "
    db.commit()
    ctx = retriever.get_hybrid_context("q", get_settings(), db)
    assert dict(ctx.passages)["Proverbs 15:1"] == row.text


@pytest.mark.parametrize(
    "passages",
    [
        [("Eph 5:25", VERSES["Ephesians 5:25"])],
        [("Ephesians 5:25", "   ")],
        [("Ephesians 5:25", VERSES["Ephesians 5:25"]), ("Ephesians 5:25", VERSES["Ephesians 5:25"])],
    ],
)
def test_context_holds_only_canonical_distinct_nonempty_passages(passages):
    with pytest.raises(ValueError):
        retriever.RetrievedContext(passages=passages)


def test_sermon_retrieval_is_off_by_default(rag_env, monkeypatch):
    monkeypatch.setattr(retriever, "_embed_for_sermons", lambda *a: pytest.fail("must not embed"))
    assert retriever.retrieve_localized_sermon_context("q", "7d0c8a5e-0000-4000-8000-000000000001", get_settings()) == ""


@pytest.fixture
def sermon_env(rag_env):
    rag_env.setenv("RAG_SERMON_DATABASE_URL", "postgresql://ro:ro@localhost:5433/sermons")
    rag_env.setenv("RAG_SERMON_EMBEDDING_API_KEY", "emb")
    rag_env.setenv("RAG_SERMON_EMBEDDING_DATA_TERMS_CONFIRMED", "true")
    get_settings.cache_clear()
    yield rag_env
    retriever._sermon_pool = None


class FakeCursor:
    def __init__(self, log):
        self.log = log

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params):
        self.log.append(("execute", sql, params))

    def fetchall(self):
        return [("passage one",), ("passage two",)]


class FakeConn:
    def __init__(self, log):
        self.log = log

    def set_session(self, **kwargs):
        self.log.append(("set_session", kwargs))

    def cursor(self):
        return FakeCursor(self.log)

    def rollback(self):
        self.log.append(("rollback",))


def test_sermon_query_is_read_only_and_filtered_to_the_church(sermon_env, monkeypatch):
    log = []
    conn = FakeConn(log)
    pool = SimpleNamespace(getconn=lambda: conn, putconn=lambda c: log.append(("putconn",)))
    monkeypatch.setattr(retriever, "_get_sermon_pool", lambda s: pool)
    monkeypatch.setattr(retriever, "_embed_for_sermons", lambda s, q: [0.5] * 1536)
    church = "7d0c8a5e-0000-4000-8000-000000000001"

    out = retriever.retrieve_localized_sermon_context("q", church, get_settings())

    assert out == "passage one\n---\npassage two"
    assert log[0] == ("set_session", {"readonly": True})
    assert log[1] == ("execute", "SET LOCAL statement_timeout = 5000", None)
    _, sql, params = log[2]
    assert params["church"] == church
    assert 'c."churchId" = %(church)s::uuid' in sql
    assert 's."churchId" = %(church)s::uuid' in sql
    assert "'READY'" in sql and '"takedownAt" IS NULL' in sql
    assert log[-1] == ("putconn",)


def test_sermon_retrieval_rejects_a_non_uuid_church(sermon_env, monkeypatch):
    monkeypatch.setattr(retriever, "_embed_for_sermons", lambda *a: pytest.fail("must not embed"))
    assert retriever.retrieve_localized_sermon_context("q", "1 OR 1=1", get_settings()) == ""


def test_sermon_pool_uses_only_the_dedicated_url(sermon_env, monkeypatch):
    import psycopg2.pool

    seen = {}
    monkeypatch.setenv("DATABASE_URL", "postgresql://app@localhost/byhigm")
    monkeypatch.setattr(psycopg2.pool, "ThreadedConnectionPool", lambda lo, hi, dsn: seen.setdefault("dsn", dsn))
    retriever._sermon_pool = None
    retriever._get_sermon_pool(get_settings())
    assert seen["dsn"] == "postgresql://ro:ro@localhost:5433/sermons"


# --- Hygiene ---------------------------------------------------------------


def _source_files():
    skip = {".venv", "__pycache__", ".pytest_cache"}
    for path in ROOT.rglob("*"):
        if path.is_file() and not skip.intersection(path.parts) and path.suffix in {".py", ".txt", ".md", ".ini", ""}:
            yield path


def test_every_source_file_is_plain_ascii():
    for path in _source_files():
        text = path.read_text(encoding="utf-8")
        assert all(ord(c) < 128 for c in text), path


def test_requirements_are_pinned_exactly():
    for name in ("requirements.txt", "requirements-dev.txt"):
        lines = [
            line.strip()
            for line in (ROOT / name).read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.startswith(("#", "-r"))
        ]
        assert lines, name
        for line in lines:
            assert re.fullmatch(r"[A-Za-z0-9_.\-\[\]]+==[0-9][A-Za-z0-9.]*", line), line


def test_pytest_is_a_dev_requirement_only():
    assert "pytest==" in (ROOT / "requirements-dev.txt").read_text(encoding="utf-8")
    assert "pytest" not in (ROOT / "requirements.txt").read_text(encoding="utf-8")


def test_no_emoji_prints_or_in_production_comments():
    for path in _source_files():
        if path.suffix != ".py" or "tests" in path.parts:
            continue
        text = path.read_text(encoding="utf-8")
        assert "in production" not in text.lower(), path
        assert "on_event" not in text, path


def test_readme_states_status_and_authority():
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    assert "not wired into MyVow" in text
    assert "src/lib/scripture/" in text and "authoritative" in text
    assert "What the Python scanner does not cover" in text
    for name in ("RAG_LLM_PROVIDER", "RAG_DATABASE_URL", "RAG_API_KEY", "RAG_LLM_DATA_TERMS_CONFIRMED"):
        assert name in text
