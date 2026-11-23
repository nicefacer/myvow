/**
 * Tunables for the staged retrieval pipeline: how wide to overfetch, how many
 * passages to keep, and where the self-hosted cross-encoder reranker lives.
 *
 * Unlike src/lib/sermons/embedding-config.ts, which exports constants read once
 * at import, these are FUNCTIONS that read process.env on every call. That is
 * deliberate: tests can set process.env and observe the clamping directly,
 * without resetting the module registry.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

import { MAX_SEARCH_LIMIT } from '@/lib/sermons/search'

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
 * How many candidates the first stage fetches before reranking. Default 20,
 * never more than MAX_SEARCH_LIMIT, which is all searchSermons will return.
 */
export function candidatePool(): number {
  return Math.min(intEnv('RETRIEVAL_CANDIDATE_POOL', 20), MAX_SEARCH_LIMIT)
}

/**
 * How many passages the pipeline returns. Default 6. Clamped against the live
 * candidatePool(), not the raw env value, so k can never exceed what is fetched.
 */
export function finalK(): number {
  return Math.min(intEnv('RETRIEVAL_FINAL_K', 6), candidatePool())
}

/** The most passages any one sermon may contribute to the final set. Default 2. */
export function perSermonCap(): number {
  return intEnv('RETRIEVAL_PER_SERMON_CAP', 2)
}

/** How long to wait for the reranker before falling back to first-stage order. Default 2000ms. */
export function rerankTimeoutMs(): number {
  return intEnv('RERANK_TIMEOUT_MS', 2000)
}

/** The reranker host root. Unset means no reranker: the pipeline skips that stage. */
export function rerankBaseUrl(): string | undefined {
  return process.env.RERANK_BASE_URL?.trim() || undefined
}

/** The reranker model id. Matters only to servers that host more than one model. */
export function rerankModel(): string {
  return strEnv('RERANK_MODEL', 'BAAI/bge-reranker-base')
}

/** The reranker API key. A self-hosted server often needs none, so this may be unset. */
export function rerankApiKey(): string | undefined {
  return process.env.RERANK_API_KEY?.trim() || undefined
}
