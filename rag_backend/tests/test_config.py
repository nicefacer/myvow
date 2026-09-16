"""Items 5, 6 and 8: explicit provider, dedicated database, key and bind address."""
import pytest

from core.config import ConfigError, get_settings
from tests.conftest import ROOT


def test_nothing_configured_refuses_to_start_and_names_the_variables(clean_env):
    with pytest.raises(ConfigError) as info:
        get_settings()
    message = str(info.value)
    for name in (
        "RAG_LLM_PROVIDER",
        "RAG_LLM_BASE_URL",
        "RAG_LLM_MODEL",
        "RAG_LLM_API_KEY",
        "RAG_LLM_DATA_TERMS_CONFIRMED",
        "RAG_DATABASE_URL",
        "RAG_API_KEY",
    ):
        assert name in message
    assert "refuses to start" in message


@pytest.mark.parametrize(
    "missing",
    ["RAG_LLM_PROVIDER", "RAG_LLM_BASE_URL", "RAG_LLM_MODEL", "RAG_LLM_API_KEY"],
)
def test_each_provider_field_is_required(rag_env, missing):
    rag_env.delenv(missing)
    with pytest.raises(ConfigError, match=missing):
        get_settings()


def test_blank_provider_field_is_rejected(rag_env):
    rag_env.setenv("RAG_LLM_MODEL", "   ")
    with pytest.raises(ConfigError, match="RAG_LLM_MODEL"):
        get_settings()


def test_data_terms_must_be_confirmed(rag_env):
    rag_env.setenv("RAG_LLM_DATA_TERMS_CONFIRMED", "false")
    with pytest.raises(ConfigError, match="BAA"):
        get_settings()


def test_no_deepseek_default_anywhere_in_the_service():
    for path in list(ROOT.glob("*.py")) + list(ROOT.glob("core/*.py")) + list(ROOT.glob("services/*.py")):
        assert "deepseek" not in path.read_text(encoding="utf-8").lower(), path


def test_plain_http_to_a_remote_llm_is_rejected(rag_env):
    rag_env.setenv("RAG_LLM_BASE_URL", "http://llm.example.test/v1")
    with pytest.raises(ConfigError, match="RAG_LLM_BASE_URL"):
        get_settings()


def test_plain_http_to_a_local_llm_is_allowed(rag_env):
    rag_env.setenv("RAG_LLM_BASE_URL", "http://127.0.0.1:8001/v1")
    assert get_settings().llm_base_url == "http://127.0.0.1:8001/v1"


def test_app_database_url_is_never_used(rag_env):
    rag_env.delenv("RAG_DATABASE_URL")
    rag_env.setenv("DATABASE_URL", "postgresql://app:app@localhost:5433/byhigm")
    with pytest.raises(ConfigError, match="RAG_DATABASE_URL"):
        get_settings()


def test_rag_database_url_equal_to_app_database_url_is_refused(rag_env):
    url = "postgresql://app:app@localhost:5433/byhigm"
    rag_env.setenv("DATABASE_URL", url)
    rag_env.setenv("RAG_DATABASE_URL", url)
    with pytest.raises(ConfigError, match="app's DATABASE_URL"):
        get_settings()


def test_short_api_key_is_refused(rag_env):
    rag_env.setenv("RAG_API_KEY", "short")
    with pytest.raises(ConfigError, match="RAG_API_KEY"):
        get_settings()


def test_binds_to_localhost_by_default(rag_env):
    assert get_settings().host == "127.0.0.1"


def test_run_uses_configured_bind_address(rag_env, monkeypatch):
    import uvicorn

    import main

    calls = {}
    monkeypatch.setattr(uvicorn, "run", lambda app, host, port: calls.update(host=host, port=port))
    main.run()
    assert calls == {"host": "127.0.0.1", "port": 8000}


def test_run_exits_with_the_config_message(clean_env, capsys):
    import main

    with pytest.raises(SystemExit) as info:
        main.run()
    assert info.value.code == 2
    assert "RAG_LLM_PROVIDER" in capsys.readouterr().err


def test_half_configured_pinecone_is_refused(rag_env):
    rag_env.setenv("RAG_PINECONE_API_KEY", "pc-key")
    with pytest.raises(ConfigError, match="PINECONE"):
        get_settings()


def test_sermon_retrieval_needs_every_setting(rag_env):
    rag_env.setenv("RAG_SERMON_DATABASE_URL", "postgresql://ro:ro@localhost:5433/byhigm")
    with pytest.raises(ConfigError, match="SERMON"):
        get_settings()
    rag_env.setenv("RAG_SERMON_EMBEDDING_API_KEY", "emb-key")
    get_settings.cache_clear()
    with pytest.raises(ConfigError, match="SERMON_EMBEDDING_DATA_TERMS_CONFIRMED"):
        get_settings()
    rag_env.setenv("RAG_SERMON_EMBEDDING_DATA_TERMS_CONFIRMED", "true")
    get_settings.cache_clear()
    assert get_settings().sermon_retrieval_enabled


def test_openai_api_key_of_the_app_is_not_read(rag_env):
    rag_env.setenv("OPENAI_API_KEY", "app-key")
    settings = get_settings()
    assert settings.sermon_embedding_api_key is None
    assert not settings.sermon_retrieval_enabled
