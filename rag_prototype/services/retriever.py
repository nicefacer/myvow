"""
Grounding for the model: verses, and optionally a church's own sermons.

Heavy or networked things are created on first use, never at import. Loading
the embedding model at import meant any import of this module -- a test, a
lint, a one-line script -- downloaded a model from the internet first.
"""
from __future__ import annotations

import logging
import threading
import uuid
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any

from sqlalchemy.orm import Session

from core.config import Settings
from services.citations import normalise_citation
from services.db import TRANSLATION, Verse
from services.seed import SEED_VERSES

logger = logging.getLogger("rag_prototype.retriever")

EMBEDDING_MODEL_NAME = "BAAI/bge-small-en-v1.5"


@dataclass
class RetrievedContext:
    """Passages as (canonical citation, corpus text) pairs."""

    passages: list[tuple[str, str]] = field(default_factory=list)

    def __post_init__(self) -> None:
        # Everything the model is shown as scripture must be something the
        # scripture check can hold it to: a canonical citation (the same
        # string validate_scripture compares against) with real text. A
        # passage that fails this is a bug upstream, so it is raised, not
        # quietly dropped.
        seen: set[str] = set()
        for citation, text in self.passages:
            if normalise_citation(citation) != citation:
                raise ValueError(f"Non-canonical citation in retrieved context: {citation!r}")
            if not text or not text.strip():
                raise ValueError(f"Empty verse text in retrieved context for {citation}")
            if citation in seen:
                raise ValueError(f"Duplicate citation in retrieved context: {citation}")
            seen.add(citation)

    @property
    def citations(self) -> set[str]:
        return {citation for citation, _ in self.passages}

    def render(self) -> str:
        return "\n".join(f"[{citation}] {text}" for citation, text in self.passages)


@lru_cache(maxsize=1)
def get_embedder() -> Any:
    from sentence_transformers import SentenceTransformer

    logger.info("Loading embedding model %s", EMBEDDING_MODEL_NAME)
    return SentenceTransformer(EMBEDDING_MODEL_NAME)


@lru_cache(maxsize=1)
def _pinecone_client(api_key: str) -> Any:
    from pinecone import Pinecone

    return Pinecone(api_key=api_key)


def _table_text(db: Session, citation: str) -> str | None:
    row = (
        db.query(Verse)
        .filter(Verse.citation == citation, Verse.translation == TRANSLATION)
        .first()
    )
    return row.text if row is not None else None


def _fallback_context(db: Session) -> RetrievedContext:
    """
    The seeded verses, as the verse table holds them.

    Read from the table rather than from the seed constants, so the text the
    model is shown and the text its quotes are checked against are one and the
    same. A verse the table does not hold is not offered, since any answer
    citing it would only fail the scripture check.
    """
    passages = []
    for citation, _ in SEED_VERSES:
        text = _table_text(db, citation)
        if text is not None:
            passages.append((citation, text))
    return RetrievedContext(passages=passages)


def get_hybrid_context(query: str, settings: Settings, db: Session, top_k: int = 5) -> RetrievedContext:
    """
    Verses relevant to the query, with text taken from this service's table.

    The index supplies only which citations are relevant. Its stored text is
    ignored, because an index built from another translation would otherwise
    put copyrighted or altered wording in front of the model; a citation the
    table does not hold is dropped rather than shown.
    """
    if not settings.pinecone_enabled:
        return _fallback_context(db)

    try:
        index = _pinecone_client(settings.pinecone_api_key.get_secret_value()).Index(
            settings.pinecone_index_name
        )
        vector = get_embedder().encode(query).tolist()
        results = index.query(vector=vector, top_k=top_k, include_metadata=True)
    except Exception as exc:
        logger.error("Verse retrieval failed: %s", type(exc).__name__)
        return RetrievedContext()

    passages: list[tuple[str, str]] = []
    seen: set[str] = set()
    for match in results.matches:
        metadata = getattr(match, "metadata", None) or {}
        citation = normalise_citation(str(metadata.get("citation", "")))
        if citation is None or citation in seen:
            continue
        text = _table_text(db, citation)
        if text is None:
            continue
        seen.add(citation)
        passages.append((citation, text))
    return RetrievedContext(passages=passages)


# --- Sermon retrieval ------------------------------------------------------
#
# Mirrors src/lib/sermons/search.ts, which is authoritative. The church filter
# is the security boundary: it is applied to sermon_chunks.churchId and again
# to sermons.churchId in the join, and only READY, not-taken-down sermons are
# visible. Nothing in main.py calls this; it is off unless every
# RAG_SERMON_* variable is set.

# Must match what the app uses at ingestion (src/lib/sermons/ai.ts), or the
# distances are meaningless.
SERMON_EMBEDDING_MODEL = "text-embedding-3-small"
SERMON_EMBEDDING_DIMENSIONS = 1536
SERMON_MATCH_LIMIT = 3
# A similarity search that runs longer than this is abandoned by the server,
# so a slow query cannot hold a connection to the app's database open.
SERMON_STATEMENT_TIMEOUT_MS = 5000

SERMON_SQL = """
    SELECT c."content"
    FROM "sermon_chunks" c
    JOIN "sermons" s
      ON s."id" = c."sermonId"
     AND s."churchId" = %(church)s::uuid
    WHERE c."churchId" = %(church)s::uuid
      AND s."status" = 'READY'::"SermonStatus"
      AND s."takedownAt" IS NULL
      AND c."embedding" IS NOT NULL
    ORDER BY c."embedding" <=> %(vector)s::vector
    LIMIT %(limit)s
"""

_pool_lock = threading.Lock()
_sermon_pool: Any = None


def _get_sermon_pool(settings: Settings) -> Any:
    global _sermon_pool
    with _pool_lock:
        if _sermon_pool is None:
            from psycopg2.pool import ThreadedConnectionPool

            _sermon_pool = ThreadedConnectionPool(1, 5, settings.sermon_database_url)
        return _sermon_pool


def close_sermon_pool() -> None:
    global _sermon_pool
    with _pool_lock:
        if _sermon_pool is not None:
            _sermon_pool.closeall()
        _sermon_pool = None


def _embed_for_sermons(settings: Settings, query: str) -> list[float]:
    from openai import OpenAI

    client = OpenAI(api_key=settings.sermon_embedding_api_key.get_secret_value(), timeout=30.0)
    vector = client.embeddings.create(input=[query], model=SERMON_EMBEDDING_MODEL).data[0].embedding
    if len(vector) != SERMON_EMBEDDING_DIMENSIONS or not all(isinstance(x, float) and x == x for x in vector):
        raise ValueError("Unexpected embedding shape")
    return vector


def retrieve_localized_sermon_context(query: str, user_church_id: str, settings: Settings) -> str:
    """Sermon passages from the member's own church only, or '' when unavailable."""
    if not settings.sermon_retrieval_enabled:
        return ""
    try:
        church = str(uuid.UUID(user_church_id))
    except (ValueError, TypeError, AttributeError):
        return ""

    try:
        vector = _embed_for_sermons(settings, query)
        pool = _get_sermon_pool(settings)
        conn = pool.getconn()
        try:
            # Read-only at the session level, so no statement issued through
            # this connection can change the app's database.
            conn.set_session(readonly=True)
            with conn.cursor() as cursor:
                # LOCAL: the limit ends with this read-only transaction and is
                # not left on a pooled connection.
                cursor.execute(f"SET LOCAL statement_timeout = {int(SERMON_STATEMENT_TIMEOUT_MS)}", None)
                cursor.execute(
                    SERMON_SQL,
                    {"church": church, "vector": "[" + ",".join(map(str, vector)) + "]", "limit": SERMON_MATCH_LIMIT},
                )
                rows = cursor.fetchall()
            conn.rollback()
        finally:
            pool.putconn(conn)
    except Exception as exc:
        logger.error("Sermon retrieval failed: %s", type(exc).__name__)
        return ""

    return "\n---\n".join(row[0] for row in rows)
