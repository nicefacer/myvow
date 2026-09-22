/**
 * The model calls, behind an interface.
 *
 * An interface rather than direct SDK use, so the pipeline can be tested with
 * a fake -- the same shape as PaymentGatewayAdapter in the escrow ledger, and
 * for the same reason: the orchestration is where the bugs live, and it cannot
 * be exercised if it insists on reaching a real provider.
 *
 * Embeddings and transcription are self-hosted on MyVow's own server, reached
 * over an OpenAI-compatible API. The OpenAI SDK is used only as the transport;
 * the base URL in embedding-config.ts is what makes each request go to the
 * self-hosted host rather than to OpenAI. With no base URL set, it falls back
 * to OpenAI so an unconfigured environment still works with a key.
 *
 * NOTE: the shape checking around these calls is what is tested; the live calls
 * are exercised against the running server, not in the unit suite.
 */
import OpenAI from 'openai'
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  TRANSCRIPTION_MODEL,
  EMBEDDINGS_BASE_URL,
  EMBEDDINGS_API_KEY,
  STT_BASE_URL,
  STT_API_KEY,
} from './embedding-config'

export { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, TRANSCRIPTION_MODEL }

/**
 * The self-hosted transcription server's size ceiling, mirrored here so the
 * pipeline rejects an over-large file before the upload rather than after. The
 * value matches the default faster-whisper-server / OpenAI limit; raise it if
 * the self-hosted server accepts more.
 */
export const MAX_TRANSCRIPTION_BYTES = intFromEnv('STT_MAX_BYTES', 25 * 1024 * 1024)

/**
 * Passages per embedding request.
 *
 * 32 is Text Embeddings Inference's default --max-client-batch-size; a larger
 * batch gets a 413 from a stock TEI server. Overridable for a server tuned
 * higher.
 */
export const EMBED_BATCH_SIZE = intFromEnv('EMBED_BATCH_SIZE', 32)

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

export interface SermonAiAdapter {
  embed(texts: string[]): Promise<number[][]>
  transcribe(
    audio: Buffer,
    filename: string
  ): Promise<{ text: string; durationSeconds: number | null }>
}

/**
 * Fails early and by name.
 *
 * A wrong-width vector is rejected by pgvector with a type error that points
 * at the insert rather than the cause, and a NaN passes through JSON happily
 * before breaking the same insert. Both are much cheaper to diagnose here. The
 * width comes from EMBEDDING_DIMENSIONS, so a model change that forgets the
 * column migration is caught here with the two numbers side by side.
 */
export function assertEmbeddingShape(v: number[]): void {
  if (v.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Embedding must have ${EMBEDDING_DIMENSIONS} dimensions, got ${v.length}.`)
  }
  if (!v.every((n) => Number.isFinite(n))) {
    throw new Error('Embedding contains a non-finite value; pgvector will not store it.')
  }
}

/**
 * A client for a self-hosted OpenAI-compatible service.
 *
 * `baseUrl` set  -> the self-hosted host; a placeholder key is used when the
 *                   server needs none, because the SDK requires a non-empty one.
 * `baseUrl` unset -> OpenAI, which requires OPENAI_API_KEY (the fallback path).
 */
function clientFor(baseUrl: string | undefined, apiKey: string | undefined, label: string): OpenAI {
  if (baseUrl) {
    return new OpenAI({ apiKey: apiKey || 'self-hosted-no-auth', baseURL: baseUrl })
  }
  const key = process.env.OPENAI_API_KEY?.trim()
  if (!key) {
    throw new Error(
      `${label} is not configured. Set its base URL (self-hosted) or OPENAI_API_KEY (fallback).`
    )
  }
  return new OpenAI({ apiKey: key })
}

/**
 * Embeds one batch against a self-hosted Text Embeddings Inference server.
 *
 * TEI's native POST /embed takes { inputs: string[] } and returns number[][]
 * in input order, so no re-sort is needed (the OpenAI path below cannot assume
 * that). `normalize` gives unit vectors for cosine similarity -- the index is
 * built with vector_cosine_ops -- and `truncate` clips a passage longer than
 * the model's window rather than failing the whole batch.
 */
async function teiEmbed(base: string, batch: string[]): Promise<number[][]> {
  const url = `${base.replace(/\/+$/, '')}/embed`
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (EMBEDDINGS_API_KEY) headers.authorization = `Bearer ${EMBEDDINGS_API_KEY}`

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ inputs: batch, normalize: true, truncate: true }),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`Embeddings server returned HTTP ${res.status} from ${url}. ${detail}`.trim())
  }
  const body = (await res.json()) as unknown
  if (!Array.isArray(body)) {
    throw new Error('Embeddings server returned a non-array body from /embed.')
  }
  return body as number[][]
}

export const sermonAiAdapter: SermonAiAdapter = {
  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return []

    const out: number[][] = []
    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBED_BATCH_SIZE)

      let vectors: number[][]
      if (EMBEDDINGS_BASE_URL) {
        // Self-hosted TEI, the production path.
        vectors = await teiEmbed(EMBEDDINGS_BASE_URL, batch)
      } else {
        // Fallback: an OpenAI-compatible embeddings API. Sort by index -- that
        // API does not promise input order, and a silently reordered batch
        // would attach every embedding to the wrong passage.
        const client = clientFor(undefined, EMBEDDINGS_API_KEY, 'The embeddings service')
        const res = await client.embeddings.create({ model: EMBEDDING_MODEL, input: batch })
        vectors = res.data
          .slice()
          .sort((a, b) => a.index - b.index)
          .map((d) => d.embedding as number[])
      }

      if (vectors.length !== batch.length) {
        throw new Error(`Embedded ${vectors.length} of ${batch.length} passages.`)
      }
      vectors.forEach(assertEmbeddingShape)
      out.push(...vectors)
    }
    return out
  },

  async transcribe(audio: Buffer, filename: string) {
    if (audio.byteLength > MAX_TRANSCRIPTION_BYTES) {
      throw new Error(
        `Audio is ${audio.byteLength} bytes; the transcription limit is ${MAX_TRANSCRIPTION_BYTES}. Split it first.`
      )
    }
    const client = clientFor(STT_BASE_URL, STT_API_KEY, 'The transcription service')
    const file = new File([new Uint8Array(audio)], filename)
    const res = await client.audio.transcriptions.create({
      model: TRANSCRIPTION_MODEL,
      file,
      response_format: 'verbose_json',
    })
    const body = res as unknown as { text: string; duration?: number }
    return { text: body.text, durationSeconds: body.duration ?? null }
  },
}

/**
 * Back-compat alias. The concrete adapter was named for OpenAI; it now reaches
 * whatever embedding-config.ts points at (self-hosted by default in
 * production). Kept so importers resolve during the rename; new code uses
 * sermonAiAdapter.
 */
export const openAiAdapter = sermonAiAdapter
