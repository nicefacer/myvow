/**
 * Where the sermon pipeline gets its embeddings and transcription, and at what
 * vector width.
 *
 * MyVow self-hosts these on its own server, reached over an OpenAI-compatible
 * API (text-embeddings-inference, Infinity, vLLM, LocalAI and faster-whisper-
 * server all expose `/v1/embeddings` and `/v1/audio/transcriptions`). This is
 * the one place the endpoints, the model ids and the vector width are read, so
 * moving to a different host or model is an env change, not a code change -- and
 * so `src/lib/sermons/ai.ts` (which produces vectors) and
 * `src/lib/sermons/search.ts` (which checks a query vector's width) cannot drift
 * to two different dimensions, which they previously could: each hardcoded 1536.
 *
 * THE VECTOR WIDTH MUST MATCH THE DATABASE. sermon_chunks.embedding is
 * vector(N); a model that emits a different width fails every insert. Change
 * EMBEDDING_DIMENSIONS and the pgvector column together, in one migration, or
 * retrieval breaks. assertEmbeddingShape() catches a mismatch at the insert
 * with a clear message rather than as an opaque pgvector type error.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** Reads a positive integer env var, or falls back. Never returns NaN or <= 0. */
function intEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

function strEnv(name: string, fallback: string): string {
  const raw = process.env[name]?.trim()
  return raw && raw.length > 0 ? raw : fallback
}

/**
 * The width of a stored embedding, and of the sermon_chunks.embedding column.
 *
 * Default 384 matches the production model (BAAI/bge-small-en-v1.5) and the
 * migrated pgvector column. Change EMBEDDING_DIMENSIONS and the column together
 * in one migration if the model ever changes width.
 */
export const EMBEDDING_DIMENSIONS = intEnv('EMBEDDING_DIMENSIONS', 384)

/**
 * The embedding model id.
 *
 * The self-hosted TEI server serves one model and ignores this field on its
 * native /embed route; it matters only for the OpenAI-compatible fallback,
 * whose model must emit EMBEDDING_DIMENSIONS-wide vectors or every insert is
 * rejected by assertEmbeddingShape.
 */
export const EMBEDDING_MODEL = strEnv('EMBEDDING_MODEL', 'BAAI/bge-small-en-v1.5')

/** The transcription model id the self-hosted STT server serves. */
export const TRANSCRIPTION_MODEL = strEnv('STT_MODEL', 'whisper-1')

/**
 * Base URLs for the two self-hosted services.
 *
 * EMBEDDINGS_BASE_URL is the Text Embeddings Inference host root; the adapter
 * calls its native `/embed` route. STT_BASE_URL is an OpenAI-compatible root
 * (ends in /v1); transcription goes through the OpenAI SDK against it. When a
 * base URL is unset the adapter falls back to OpenAI for that call, so an
 * environment not yet pointed at the self-hosted server still functions with an
 * OpenAI key -- the pipeline never silently half-configures.
 */
export const EMBEDDINGS_BASE_URL = process.env.EMBEDDINGS_BASE_URL?.trim() || undefined
export const STT_BASE_URL = process.env.STT_BASE_URL?.trim() || undefined

/**
 * API keys for the self-hosted services.
 *
 * A self-hosted server often needs no auth; the OpenAI SDK still requires a
 * non-empty key, so a placeholder is used when a base URL is set but no key is.
 * When no base URL is set at all, OPENAI_API_KEY is required (the fallback).
 */
export const EMBEDDINGS_API_KEY = process.env.EMBEDDINGS_API_KEY?.trim() || undefined
export const STT_API_KEY = process.env.STT_API_KEY?.trim() || undefined
