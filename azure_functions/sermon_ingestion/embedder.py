"""
Embeds passages with the same model and width as the app
(src/lib/sermons/ai.ts), so search compares like with like.

This file had drifted: it still asked OpenAI for text-embedding-3-small at 1536
dimensions long after the app moved to a self-hosted BAAI model and the column
became narrower. Every insert from this Function would have been rejected by
pgvector, because a 1536-wide vector does not go into a narrower column. The
width now comes from embedding_config.py, which mirrors the app's single source
of truth, so the two cannot disagree again without the shared constant moving.

truncate is FALSE on the request, deliberately. With it on, a passage longer
than the model's window is clipped and embedded anyway: a valid-looking vector
for the first part of the text, the whole text stored beside it, and the tail
simply not searchable -- no error, nothing in a log. assert_embeddable_length
makes that unreachable before anything is sent; the server refusing is the
backstop behind it.
"""
import math

import requests

from .embedding_config import (
    EMBEDDING_CHARS_PER_TOKEN,
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MAX_CHARS,
    EMBEDDING_MAX_TOKENS,
    EMBEDDING_MODEL,
    EMBEDDINGS_API_KEY,
    EMBEDDINGS_BASE_URL,
)

# 32 is Text Embeddings Inference's default --max-client-batch-size; a larger
# batch gets a 413 from a stock TEI server.
EMBED_BATCH_SIZE = 32

EMBED_TIMEOUT_SECONDS = 120


def assert_embeddable_length(text: str, label: str) -> None:
    """Refuses text that would not survive the model's window intact."""
    if len(text) > EMBEDDING_MAX_CHARS:
        raise RuntimeError(
            "%s is %d characters; the embedding budget is %d (%d tokens at %s chars each). "
            "Split it into continuation parts rather than letting the server clip it."
            % (
                label,
                len(text),
                EMBEDDING_MAX_CHARS,
                EMBEDDING_MAX_TOKENS,
                EMBEDDING_CHARS_PER_TOKEN,
            )
        )


def _assert_shape(vector) -> None:
    if len(vector) != EMBEDDING_DIMENSIONS:
        raise RuntimeError(
            "Embedding must have %d dimensions, got %d."
            % (EMBEDDING_DIMENSIONS, len(vector))
        )
    if not all(math.isfinite(float(x)) for x in vector):
        raise RuntimeError("Embedding contains a non-finite value; pgvector will not store it.")


def _tei_embed(base: str, batch: list, post=None) -> list:
    """One batch against the self-hosted TEI server's native /embed route.

    TEI returns vectors in input order, so no re-sort is needed. `normalize`
    gives unit vectors for cosine similarity -- the index is built with
    vector_cosine_ops.
    """
    url = "%s/embed" % base.rstrip("/")
    headers = {"content-type": "application/json"}
    if EMBEDDINGS_API_KEY:
        headers["authorization"] = "Bearer %s" % EMBEDDINGS_API_KEY

    send = post or requests.post
    response = send(
        url,
        json={"inputs": batch, "normalize": True, "truncate": False},
        headers=headers,
        timeout=EMBED_TIMEOUT_SECONDS,
    )
    if response.status_code != 200:
        raise RuntimeError(
            "Embeddings server returned HTTP %d from %s." % (response.status_code, url)
        )
    body = response.json()
    if not isinstance(body, list):
        raise RuntimeError("Embeddings server returned a non-array body from /embed.")
    return body


def _openai_embed(batch: list, client_factory) -> list:
    """Fallback for an environment not yet pointed at the self-hosted server."""
    client = client_factory()
    response = client.embeddings.create(input=batch, model=EMBEDDING_MODEL)
    # Sorted by index: the API does not promise input order, and a reordered
    # batch would attach every vector to the wrong passage.
    return [d.embedding for d in sorted(response.data, key=lambda d: d.index)]


def _default_openai_client():
    import os

    from openai import OpenAI

    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError(
            "The embeddings service is not configured. Set EMBEDDINGS_BASE_URL "
            "(self-hosted) or OPENAI_API_KEY (fallback)."
        )
    return OpenAI(api_key=api_key)


def embed_texts(texts: list, client_factory=_default_openai_client, post=None) -> list:
    if not texts:
        return []

    # Checked before anything is sent, so an over-long passage fails the job
    # rather than being half-embedded alongside passages that succeeded.
    for i, text in enumerate(texts):
        assert_embeddable_length(text, "Passage %d" % i)

    out = []
    for i in range(0, len(texts), EMBED_BATCH_SIZE):
        batch = texts[i : i + EMBED_BATCH_SIZE]
        if EMBEDDINGS_BASE_URL:
            vectors = _tei_embed(EMBEDDINGS_BASE_URL, batch, post=post)
        else:
            vectors = _openai_embed(batch, client_factory)

        if len(vectors) != len(batch):
            raise RuntimeError("Embedded %d of %d passages." % (len(vectors), len(batch)))
        for vector in vectors:
            _assert_shape(vector)
        out.extend(vectors)
    return out
