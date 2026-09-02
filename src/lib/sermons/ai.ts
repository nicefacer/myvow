/**
 * The model calls, behind an interface.
 *
 * An interface rather than direct SDK use, so the pipeline can be tested with
 * a fake -- the same shape as PaymentGatewayAdapter in the escrow ledger, and
 * for the same reason: the orchestration is where the bugs live, and it cannot
 * be exercised if it insists on reaching a real provider.
 *
 * NOTE: neither call here is verified. The repo has no OpenAI key and this has
 * never run against the live API. What is tested is the shape checking around
 * it, which is where a wrong result would otherwise surface as an opaque
 * database error.
 */
import OpenAI from 'openai'

export const EMBEDDING_MODEL = 'text-embedding-3-small'
export const EMBEDDING_DIMENSIONS = 1536
export const TRANSCRIPTION_MODEL = 'whisper-1'

/** Whisper rejects anything larger. Longer audio has to be split first. */
export const MAX_TRANSCRIPTION_BYTES = 25 * 1024 * 1024

/** Keeps a single request well inside the provider's token ceiling. */
export const EMBED_BATCH_SIZE = 64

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
 * before breaking the same insert. Both are much cheaper to diagnose here.
 */
export function assertEmbeddingShape(v: number[]): void {
  if (v.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Embedding must have ${EMBEDDING_DIMENSIONS} dimensions, got ${v.length}.`)
  }
  if (!v.every((n) => Number.isFinite(n))) {
    throw new Error('Embedding contains a non-finite value; pgvector will not store it.')
  }
}

function client(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set.')
  return new OpenAI({ apiKey })
}

export const openAiAdapter: SermonAiAdapter = {
  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return []

    const out: number[][] = []
    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBED_BATCH_SIZE)
      const res = await client().embeddings.create({ model: EMBEDDING_MODEL, input: batch })

      // Sort by index: the API does not promise results come back in input
      // order, and a silently reordered batch would attach every embedding to
      // the wrong passage -- retrieval would still "work", just wrongly.
      const vectors = res.data
        .slice()
        .sort((a, b) => a.index - b.index)
        .map((d) => d.embedding as number[])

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
    const file = new File([new Uint8Array(audio)], filename)
    const res = await client().audio.transcriptions.create({
      model: TRANSCRIPTION_MODEL,
      file,
      response_format: 'verbose_json',
    })
    const body = res as unknown as { text: string; duration?: number }
    return { text: body.text, durationSeconds: body.duration ?? null }
  },
}
