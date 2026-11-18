"""
Where this Function gets its embeddings, and at what width.

Mirrors src/lib/sermons/embedding-config.ts. The app and this Function write
into the SAME pgvector column and their vectors are compared against the same
query vectors, so a disagreement about the model or the width here is not a
style difference -- it is a corpus where half the passages cannot be matched.

Kept free of heavy imports so chunker.py can read the budget without pulling in
an HTTP client.
"""
import math
import os

# The model, the width and the window. bge-m3 replaced bge-small-en-v1.5: that
# model read 512 tokens, which capped a passage at roughly 375 tokens and cut
# every long argument. bge-m3 reads 8192 and emits 1024 dimensions.
EMBEDDING_MODEL = os.environ.get("EMBEDDING_MODEL", "").strip() or "BAAI/bge-m3"
EMBEDDING_DIMENSIONS = 1024
EMBEDDING_MAX_TOKENS = 8192

# Deliberately pessimistic: nothing here can count tokens without the model's
# own tokenizer, so the budget is in characters and errs small. Being wrong this
# way wastes a little window; being wrong the other way loses text from a vector
# silently, which is the failure the budget exists to prevent.
EMBEDDING_CHARS_PER_TOKEN = 3.0

# 64 tokens held back for the special tokens the server adds.
EMBEDDING_MAX_CHARS = int(
    math.floor(max(EMBEDDING_MAX_TOKENS - 64, 1) * EMBEDDING_CHARS_PER_TOKEN)
)

EMBEDDINGS_BASE_URL = os.environ.get("EMBEDDINGS_BASE_URL", "").strip() or None
EMBEDDINGS_API_KEY = os.environ.get("EMBEDDINGS_API_KEY", "").strip() or None
