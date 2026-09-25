"""
Embeds passages with the same model and width as the app
(src/lib/sermons/ai.ts), so search compares like with like.
"""
import math
import os

from openai import OpenAI

EMBEDDING_MODEL = "text-embedding-3-small"
EMBEDDING_DIMENSIONS = 1536
EMBED_BATCH_SIZE = 64


def _client() -> OpenAI:
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not set.")
    return OpenAI(api_key=api_key)


def embed_texts(texts: list, client_factory=_client) -> list:
    if not texts:
        return []
    client = client_factory()
    out = []
    for i in range(0, len(texts), EMBED_BATCH_SIZE):
        batch = texts[i : i + EMBED_BATCH_SIZE]
        response = client.embeddings.create(input=batch, model=EMBEDDING_MODEL)
        # Sorted by index: the API does not promise input order, and a
        # reordered batch would attach every vector to the wrong passage.
        vectors = [d.embedding for d in sorted(response.data, key=lambda d: d.index)]
        if len(vectors) != len(batch):
            raise RuntimeError(f"Embedded {len(vectors)} of {len(batch)} passages.")
        for v in vectors:
            if len(v) != EMBEDDING_DIMENSIONS or not all(math.isfinite(float(x)) for x in v):
                raise RuntimeError("Embedding has the wrong width or a non-finite value.")
        out.extend(vectors)
    return out
