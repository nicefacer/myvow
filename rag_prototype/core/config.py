"""
Service configuration, read from RAG_-prefixed environment variables only.

Why a prefix, and why no defaults for anything that decides where data goes:
this service can be started from the same shell or host as the MyVow app. The
app's DATABASE_URL points at the app's database and the app's OPENAI_API_KEY
sits under the app's data terms. Picking either up by accident would let this
service create tables in the app's database, or send counseling text to a
provider under terms nobody reviewed for it. So every such value must be set
under its own RAG_ name, and a missing one stops the service before it serves a
single request.

There is deliberately no .env file loading. A .env in the working directory
could be the app's own, which is exactly the file this module refuses to read.
"""
from __future__ import annotations

import os
from functools import lru_cache
from urllib.parse import urlparse

from pydantic import Field, SecretStr, ValidationError, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_PREFIX = "RAG_"

# Hosts where plain http is acceptable for the LLM endpoint: a self-hosted
# model on the same machine never puts the text on a network.
LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})

# Long enough that guessing is not a strategy; short enough to paste.
MIN_API_KEY_LENGTH = 32
# A generated key of 32 characters uses far more distinct characters than
# this (32 random hex digits use about 14). Fewer means a typed placeholder --
# "aaaa...", "changeme" repeated -- that length alone would have let through.
MIN_API_KEY_DISTINCT_CHARS = 10

# Spellings of this machine, which all reach the same database server.
_LOOPBACK = frozenset({"localhost", "127.0.0.1", "::1", "0.0.0.0"})
_DEFAULT_PORTS = {"postgresql": 5432, "mysql": 3306}


def database_identity(url: str) -> tuple[str, ...]:
    """
    What a database URL points at: engine, server, port and database name.

    Credentials, driver suffixes, query parameters and the spelling of
    localhost are not part of it. Comparing raw strings let
    "postgres://svc:pw@127.0.0.1/byhigm" pass as different from the app's
    "postgresql://app:pw@localhost:5432/byhigm?schema=public" -- which is the
    same database.
    """
    from sqlalchemy.engine import make_url
    from sqlalchemy.exc import ArgumentError

    try:
        parsed = make_url(url)
    except (ArgumentError, ValueError):
        return ("unparsed", url.strip())
    engine = parsed.drivername.split("+", 1)[0].lower()
    if engine == "postgres":
        engine = "postgresql"
    if engine == "sqlite":
        database = parsed.database or ""
        resolved = os.path.normcase(os.path.abspath(database)) if database and database != ":memory:" else database
        return (engine, resolved)
    host = (parsed.host or "localhost").lower()
    if host in _LOOPBACK:
        host = "localhost"
    port = parsed.port or _DEFAULT_PORTS.get(engine, 0)
    return (engine, host, str(port), (parsed.database or "").lower())


class ConfigError(RuntimeError):
    """Raised when the service is not configured well enough to start."""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix=ENV_PREFIX,
        case_sensitive=False,
        extra="ignore",
        str_strip_whitespace=True,
    )

    # --- LLM provider. Every field is required: there is no default provider,
    # because a default is a decision about where counseling text goes, and
    # that decision needs a BAA and no-training terms behind it.
    llm_provider: str = Field(min_length=1)
    llm_base_url: str = Field(min_length=1)
    llm_model: str = Field(min_length=1)
    llm_api_key: SecretStr
    # The operator's statement that the provider above is under a BAA and
    # contract terms forbidding training on the text. The AI-companion
    # disclosure promises members their conversations are not used to train
    # models; without this, nothing here would make that promise true.
    llm_data_terms_confirmed: bool

    # --- This service's own database. Never the app's.
    database_url: str = Field(min_length=1)

    # --- Inbound auth and bind address.
    api_key: SecretStr
    host: str = "127.0.0.1"
    port: int = Field(default=8000, ge=1, le=65535)

    # --- Optional vector retrieval. Without it, the service grounds answers
    # in its seeded verses only.
    pinecone_api_key: SecretStr | None = None
    pinecone_index_name: str | None = None

    # --- Optional sermon retrieval. Reads the app's sermon_chunks, so it is
    # off unless every one of these is set on purpose.
    sermon_database_url: str | None = None
    sermon_embedding_api_key: SecretStr | None = None
    sermon_embedding_data_terms_confirmed: bool = False

    max_retries: int = Field(default=2, ge=0, le=5)

    @field_validator("llm_base_url")
    @classmethod
    def _base_url_is_encrypted(cls, value: str) -> str:
        parsed = urlparse(value)
        # A key in the URL is logged by every proxy and error message that
        # prints it; the key belongs in RAG_LLM_API_KEY. A query or fragment
        # has no place in a base URL the SDK appends paths to.
        if parsed.username or parsed.password:
            raise ValueError("must not contain credentials; set RAG_LLM_API_KEY instead")
        if parsed.query or parsed.fragment:
            raise ValueError("must not contain a query string or fragment")
        if parsed.scheme == "https" and parsed.hostname:
            return value
        if parsed.scheme == "http" and parsed.hostname in LOCAL_HOSTS:
            return value
        raise ValueError(
            "must be an https URL, or http only for a model served on this machine"
        )

    @field_validator("llm_data_terms_confirmed")
    @classmethod
    def _terms_confirmed(cls, value: bool) -> bool:
        if not value:
            raise ValueError(
                "must be true, and may only be set once the provider is under a BAA "
                "and terms that forbid training on submitted text"
            )
        return value

    @field_validator("api_key")
    @classmethod
    def _api_key_is_long(cls, value: SecretStr) -> SecretStr:
        key = value.get_secret_value().strip()
        if len(key) < MIN_API_KEY_LENGTH:
            raise ValueError(f"must be at least {MIN_API_KEY_LENGTH} characters")
        if len(set(key)) < MIN_API_KEY_DISTINCT_CHARS:
            raise ValueError(
                f"must be a generated secret using at least {MIN_API_KEY_DISTINCT_CHARS} different characters"
            )
        return value

    @model_validator(mode="after")
    def _contained(self) -> "Settings":
        own = database_identity(self.database_url)
        app_db = os.environ.get("DATABASE_URL", "").strip()
        if app_db and own == database_identity(app_db):
            raise ValueError(
                f"{ENV_PREFIX}DATABASE_URL must not be the app's DATABASE_URL; this "
                "service creates and seeds its own table and needs its own database"
            )
        if self.sermon_database_url and own == database_identity(self.sermon_database_url):
            raise ValueError(
                f"{ENV_PREFIX}DATABASE_URL must not equal {ENV_PREFIX}SERMON_DATABASE_URL; "
                "the sermon connection is the app's database and is read-only"
            )

        # The inbound key is held by callers; a key this service sends
        # outward is held by a provider. One secret doing both means either
        # side can impersonate the other.
        inbound = self.api_key.get_secret_value().strip()
        for name, outward in (
            ("LLM_API_KEY", self.llm_api_key),
            ("PINECONE_API_KEY", self.pinecone_api_key),
            ("SERMON_EMBEDDING_API_KEY", self.sermon_embedding_api_key),
        ):
            if outward is not None and outward.get_secret_value().strip() == inbound:
                raise ValueError(f"{ENV_PREFIX}API_KEY must not be the same secret as {ENV_PREFIX}{name}")

        if bool(self.pinecone_api_key) != bool(self.pinecone_index_name):
            raise ValueError(
                f"set both {ENV_PREFIX}PINECONE_API_KEY and {ENV_PREFIX}PINECONE_INDEX_NAME, or neither"
            )

        sermon_parts = (self.sermon_database_url, self.sermon_embedding_api_key)
        if any(sermon_parts) and not all(sermon_parts):
            raise ValueError(
                f"set both {ENV_PREFIX}SERMON_DATABASE_URL and "
                f"{ENV_PREFIX}SERMON_EMBEDDING_API_KEY, or neither"
            )
        if all(sermon_parts) and not self.sermon_embedding_data_terms_confirmed:
            raise ValueError(
                f"{ENV_PREFIX}SERMON_EMBEDDING_DATA_TERMS_CONFIRMED must be true to enable "
                "sermon retrieval, because the member's message is sent for embedding"
            )
        return self

    @property
    def pinecone_enabled(self) -> bool:
        return bool(self.pinecone_api_key and self.pinecone_index_name)

    @property
    def sermon_retrieval_enabled(self) -> bool:
        return bool(
            self.sermon_database_url
            and self.sermon_embedding_api_key
            and self.sermon_embedding_data_terms_confirmed
        )


def _describe(error: ValidationError) -> str:
    """One line per problem, named by the environment variable to set."""
    lines = []
    for item in error.errors():
        loc = [str(part) for part in item.get("loc", ()) if part]
        name = f"{ENV_PREFIX}{loc[0].upper()}" if loc else "configuration"
        if item.get("type") == "missing":
            lines.append(f"  {name}: required and not set")
        else:
            message = str(item.get("msg", "invalid")).removeprefix("Value error, ")
            lines.append(f"  {name}: {message}")
    return "\n".join(lines)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """
    The validated settings, built once.

    Lazy rather than module-level so that importing this package (as the tests
    do) never requires a configured environment, while starting the service
    always does.
    """
    try:
        return Settings()
    except ValidationError as error:
        raise ConfigError(
            "rag_prototype refuses to start: its configuration is incomplete or unsafe.\n"
            + _describe(error)
            + "\nSee rag_prototype/README.md for every variable."
        ) from None
