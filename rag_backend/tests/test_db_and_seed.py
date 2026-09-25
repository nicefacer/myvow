"""Items 6 and 7: no side effects at import; WEB text only, taken from the corpus."""
import gzip
import re
import importlib
import subprocess
import sys

from sqlalchemy import inspect

from services.citations import resolve_book
from services.db import TRANSLATION, Verse, create_schema, dispose_engine, init_engine, open_session
from services.retriever import _fallback_context
from services.seed import SEED_VERSES, seed_verses
from tests.conftest import REPO_ROOT, ROOT

CORPUS = REPO_ROOT / "prisma" / "data" / "scripture" / "web-protestant.txt.gz"

# eBible codes for the books the seed uses (see src/lib/scripture/books.ts).
EBIBLE = {"Ephesians": "EPH", "Colossians": "COL", "1 Corinthians": "1CO", "Proverbs": "PRO"}


def _corpus_text(citation: str) -> str:
    book, ref = citation.rsplit(" ", 1)
    prefix = f"{EBIBLE[book]} {ref} "
    with gzip.open(CORPUS, "rt", encoding="utf-8") as handle:
        for line in handle:
            if line.startswith(prefix):
                return line[len(prefix) :].rstrip("\n")
    raise AssertionError(f"{citation} not in corpus")


def test_every_seed_verse_is_the_exact_corpus_text():
    for citation, text in SEED_VERSES:
        assert resolve_book(citation.rsplit(" ", 1)[0])
        assert text == _corpus_text(citation), citation


def test_no_esv_wording_is_seeded_or_used_as_fallback(db):
    esv = "as christ loved the church"
    for _, text in SEED_VERSES:
        assert esv not in text.lower()
    assert all(esv not in text.lower() for _, text in _fallback_context(db).passages)
    for path in list(ROOT.glob("*.py")) + list(ROOT.glob("core/*.py")) + list(ROOT.glob("services/*.py")):
        source = path.read_text(encoding="utf-8")
        assert not re.search(r"""["']ESV["']""", source), path


def test_fallback_context_is_the_seed_set(db):
    assert _fallback_context(db).passages == list(SEED_VERSES)


def test_translation_defaults_to_web(tmp_path):
    engine = init_engine(f"sqlite:///{(tmp_path / 't.db').as_posix()}")
    try:
        create_schema(engine)
        session = open_session()
        session.add(Verse(citation="Proverbs 15:1", text=dict(SEED_VERSES)["Proverbs 15:1"]))
        session.commit()
        assert session.get(Verse, "Proverbs 15:1").translation == TRANSLATION == "WEB"
        session.close()
    finally:
        dispose_engine()


def test_importing_the_service_creates_no_engine_and_no_tables(tmp_path):
    # A fresh interpreter, with a database URL in the environment, imports every
    # module. The database file must not appear.
    target = tmp_path / "should_not_exist.db"
    env = {
        "PATH": "",
        "SYSTEMROOT": __import__("os").environ.get("SYSTEMROOT", ""),
        "DATABASE_URL": f"sqlite:///{target.as_posix()}",
        "RAG_DATABASE_URL": f"sqlite:///{target.as_posix()}",
    }
    code = (
        "import sys; sys.modules['sentence_transformers'] = None\n"
        "import main, services.db, services.retriever, services.llm, services.guardrails\n"
        "assert services.db._engine is None\n"
    )
    result = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert not target.exists()


def test_create_schema_is_the_step_that_creates_the_table(tmp_path):
    url = f"sqlite:///{(tmp_path / 's.db').as_posix()}"
    engine = init_engine(url)
    try:
        assert "verses" not in inspect(engine).get_table_names()
        create_schema(engine)
        assert "verses" in inspect(engine).get_table_names()
    finally:
        dispose_engine()


def test_seed_repairs_a_previously_seeded_copyrighted_row(tmp_path):
    engine = init_engine(f"sqlite:///{(tmp_path / 'r.db').as_posix()}")
    try:
        create_schema(engine)
        session = open_session()
        session.add(Verse(citation="Ephesians 5:25", text="old copyrighted rendering", translation="OTHER"))
        session.commit()
        written = seed_verses(session)
        assert written == len(SEED_VERSES)
        row = session.get(Verse, "Ephesians 5:25")
        assert row.text == dict(SEED_VERSES)["Ephesians 5:25"]
        assert row.translation == "WEB"
        assert seed_verses(session) == 0
        session.close()
    finally:
        dispose_engine()


def test_open_session_before_startup_fails_loudly():
    import pytest

    dispose_engine()
    with pytest.raises(RuntimeError, match="not initialised"):
        open_session()


def test_retriever_import_does_not_load_the_embedding_model():
    import services.retriever as retriever

    importlib.reload(retriever)
    assert retriever.get_embedder.cache_info().currsize == 0
    assert sys.modules.get("sentence_transformers") is None
