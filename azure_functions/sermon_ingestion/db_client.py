"""
Writes a sermon's passages to Postgres.

The only table this Function writes. Every statement runs in one transaction
that first locks the sermon row and checks, in the database, that:

  - the sermon exists and belongs to the church named by the blob path, so a
    path can never put passages under another church;
  - it is an audio sermon at EMBEDDING, so a takedown that already happened
    wins (and one that starts during the write waits for this transaction,
    then deletes what it wrote);
  - it has no in-app transcription job, so the two pipelines never both write.

Passages are replaced, not appended, so a retry leaves one set. They are not
searchable until the app grants READY after its scripture scan.

The connection string is SERMON_INGEST_DATABASE_URL: a role that may only
SELECT knowledge_documents and sermon_jobs and INSERT/DELETE document_chunks (SQL in
docs/sermon-ingestion.md), over TLS.
"""
import math
import os
import uuid
from urllib.parse import parse_qs, urlparse

import psycopg2

EMBEDDING_DIMENSIONS = 1536
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
_TLS_MODES = {"require", "verify-ca", "verify-full"}


class OwnershipError(RuntimeError):
    """The sermon is not in a state, or not owned in a way, that allows writing."""


def database_url() -> str:
    url = os.environ.get("SERMON_INGEST_DATABASE_URL") or ""
    if not url:
        raise RuntimeError("SERMON_INGEST_DATABASE_URL is not set.")
    parsed = urlparse(url)
    if parsed.scheme not in ("postgres", "postgresql"):
        raise RuntimeError("SERMON_INGEST_DATABASE_URL must be a postgres:// URL.")
    sslmode = (parse_qs(parsed.query).get("sslmode") or [""])[0]
    if parsed.hostname not in _LOCAL_HOSTS and sslmode not in _TLS_MODES:
        # Transcripts cross the internet between Azure and the database host.
        raise RuntimeError("SERMON_INGEST_DATABASE_URL must set sslmode=require or stricter.")
    return url


def vector_literal(vector) -> str:
    if len(vector) != EMBEDDING_DIMENSIONS:
        raise ValueError(f"Embedding must have {EMBEDDING_DIMENSIONS} dimensions, got {len(vector)}.")
    values = []
    for v in vector:
        f = float(v)
        if not math.isfinite(f):
            raise ValueError("Embedding contains a non-finite value.")
        values.append(repr(f))
    return "[" + ",".join(values) + "]"


def save_chunks(church_id: str, sermon_id: str, chunks: list, connect=psycopg2.connect) -> int:
    if not chunks:
        raise ValueError("No passages to save.")
    rows = []
    for expected, item in enumerate(chunks):
        if item["ordinal"] != expected or not str(item["content"]).strip():
            raise ValueError("Passages must be non-empty and numbered from 0 without gaps.")
        # The id is generated here: the column has no database default (Prisma
        # supplies it in the app), so an insert without one fails.
        rows.append(
            (str(uuid.uuid4()), sermon_id, church_id, expected, item["content"], vector_literal(item["embedding"]))
        )

    conn = connect(database_url())
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    'SELECT "churchId"::text, "status"::text, "sourceType"::text '
                    'FROM "knowledge_documents" WHERE "id" = %s::uuid FOR UPDATE',
                    (sermon_id,),
                )
                row = cur.fetchone()
                if row is None or row[0] != church_id:
                    raise OwnershipError("Sermon not found for this church.")
                if row[2] != "AUDIO" or row[1] != "EMBEDDING":
                    raise OwnershipError(f"Sermon is {row[1]}, not EMBEDDING.")
                cur.execute(
                    'SELECT 1 FROM "sermon_jobs" WHERE "sermonId" = %s::uuid AND "kind"::text = %s LIMIT 1',
                    (sermon_id, "TRANSCRIBE"),
                )
                if cur.fetchone() is not None:
                    raise OwnershipError("Sermon is owned by the in-app pipeline.")

                cur.execute('DELETE FROM "document_chunks" WHERE "documentId" = %s::uuid', (sermon_id,))
                for r in rows:
                    cur.execute(
                        'INSERT INTO "document_chunks" ("id", "documentId", "churchId", "ordinal", "content", "embedding") '
                        "VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s, %s::vector)",
                        r,
                    )
        return len(rows)
    finally:
        conn.close()
