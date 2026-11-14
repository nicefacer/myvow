"""
Shared fixtures.

Every test runs with a complete, valid RAG_ environment on a throwaway SQLite
file, and with the LLM, Pinecone and the embedding model replaced -- nothing
here reaches a network or downloads a model.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parent

# Shaped like a generated secret: config.py refuses a key of too few distinct
# characters, however long.
VALID_API_KEY = "rag-test-key-7f3a9c2e5b1d4f6a8c0e2b4d6f8a1c3e"

# Guard: the embedding model must never load during tests. Replacing the
# module with None makes any import of it raise immediately.
sys.modules.setdefault("sentence_transformers", None)


def _clear_rag_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in list(os.environ):
        if name.upper().startswith("RAG_") or name.upper() in {"DATABASE_URL", "OPENAI_API_KEY"}:
            monkeypatch.delenv(name, raising=False)


@pytest.fixture
def clean_env(monkeypatch: pytest.MonkeyPatch):
    from core.config import get_settings

    _clear_rag_env(monkeypatch)
    get_settings.cache_clear()
    yield monkeypatch
    get_settings.cache_clear()


@pytest.fixture
def rag_env(clean_env: pytest.MonkeyPatch, tmp_path: Path):
    values = {
        "RAG_LLM_PROVIDER": "self-hosted-test",
        "RAG_LLM_BASE_URL": "https://llm.example.test/v1",
        "RAG_LLM_MODEL": "test-model",
        "RAG_LLM_API_KEY": "test-llm-key",
        "RAG_LLM_DATA_TERMS_CONFIRMED": "true",
        "RAG_DATABASE_URL": f"sqlite:///{(tmp_path / 'rag.db').as_posix()}",
        "RAG_API_KEY": VALID_API_KEY,
    }
    for name, value in values.items():
        clean_env.setenv(name, value)
    return clean_env


@pytest.fixture
def db(rag_env):
    from core.config import get_settings
    from services.db import create_schema, dispose_engine, init_engine, open_session
    from services.seed import seed_verses

    engine = init_engine(get_settings().database_url)
    create_schema(engine)
    session = open_session()
    seed_verses(session)
    try:
        yield session
    finally:
        session.close()
        dispose_engine()
