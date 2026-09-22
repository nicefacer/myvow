/**
 * @jest-environment node
 */
import {
  assertEmbeddingShape,
  EMBEDDING_DIMENSIONS,
  MAX_TRANSCRIPTION_BYTES,
} from '@/lib/sermons/ai'

describe('assertEmbeddingShape', () => {
  it('accepts a correctly sized vector', () => {
    expect(() => assertEmbeddingShape(new Array(EMBEDDING_DIMENSIONS).fill(0.1))).not.toThrow()
  })

  // A wrong-width vector is rejected by pgvector with an opaque type error far
  // from the cause. Catching it here names the actual problem.
  it('REGRESSION: rejects a wrong-width vector, naming the expected width', () => {
    expect(() => assertEmbeddingShape([0.1, 0.2])).toThrow(new RegExp(String(EMBEDDING_DIMENSIONS)))
  })

  // NaN survives JSON and then breaks the insert. Same reasoning.
  it('REGRESSION: rejects non-finite values, which pgvector will not store', () => {
    const withNan = new Array(EMBEDDING_DIMENSIONS).fill(0.1)
    withNan[3] = Number.NaN
    expect(() => assertEmbeddingShape(withNan)).toThrow(/finite/i)

    const withInf = new Array(EMBEDDING_DIMENSIONS).fill(0.1)
    withInf[7] = Number.POSITIVE_INFINITY
    expect(() => assertEmbeddingShape(withInf)).toThrow(/finite/i)
  })

  it('rejects an empty vector', () => {
    expect(() => assertEmbeddingShape([])).toThrow()
  })
})

describe('transcription limits', () => {
  it('caps at the provider limit, so oversized audio fails before upload', () => {
    // Whisper rejects anything larger; discovering that after a long upload
    // wastes the transfer and the job attempt.
    expect(MAX_TRANSCRIPTION_BYTES).toBe(25 * 1024 * 1024)
  })
})
