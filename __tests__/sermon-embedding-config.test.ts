/**
 * The sermon pipeline's embedding/STT configuration.
 *
 * Embeddings and transcription are self-hosted on an OpenAI-compatible server;
 * these pin the two things a wrong edit breaks silently: the vector width is
 * read from one place (so ai.ts and search.ts cannot disagree, which they once
 * did -- each hardcoded 1536), and a bad EMBEDDING_DIMENSIONS value falls back
 * rather than resolving to NaN, which pgvector would reject opaquely.
 */
function freshConfig(vars: Record<string, string | undefined>) {
  const keys = [
    'EMBEDDING_DIMENSIONS',
    'EMBEDDING_MODEL',
    // Cleared and restored like the rest, or an override set by one case
    // leaks into the next -- which it did, making a shrunken budget compare
    // equal to the default one instead of smaller.
    'EMBEDDING_MAX_TOKENS',
    'STT_MODEL',
    'EMBEDDINGS_BASE_URL',
    'STT_BASE_URL',
  ]
  const prior: Record<string, string | undefined> = {}
  for (const k of keys) prior[k] = process.env[k]
  for (const k of keys) delete process.env[k]
  for (const [k, v] of Object.entries(vars)) if (v !== undefined) process.env[k] = v

  let mod: typeof import('@/lib/sermons/embedding-config')
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    mod = require('@/lib/sermons/embedding-config')
  })

  for (const k of keys) {
    if (prior[k] === undefined) delete process.env[k]
    else process.env[k] = prior[k]
  }
  return mod!
}

describe('embedding config', () => {
  it('defaults the width to 1024 to match the production model and column', () => {
    expect(freshConfig({}).EMBEDDING_DIMENSIONS).toBe(1024)
    expect(freshConfig({}).EMBEDDING_MODEL).toBe('BAAI/bge-m3')
  })

  it('takes the self-hosted width from EMBEDDING_DIMENSIONS', () => {
    expect(freshConfig({ EMBEDDING_DIMENSIONS: '768' }).EMBEDDING_DIMENSIONS).toBe(768)
  })

  // The budget that keeps text out of the server's truncation path. It is in
  // characters because nothing here can count tokens, and it holds some window
  // back for the special tokens the server adds.
  it('budgets characters pessimistically from the token window', () => {
    const config = freshConfig({})
    expect(config.EMBEDDING_MAX_TOKENS).toBe(8192)
    expect(config.EMBEDDING_CHARS_PER_TOKEN).toBeLessThanOrEqual(3.5)
    expect(config.EMBEDDING_MAX_CHARS).toBeLessThan(
      config.EMBEDDING_MAX_TOKENS * config.EMBEDDING_CHARS_PER_TOKEN
    )
    expect(config.EMBEDDING_MAX_CHARS).toBeGreaterThan(0)
  })

  it('shrinks the character budget with a smaller window', () => {
    const small = freshConfig({ EMBEDDING_MAX_TOKENS: '512' })
    expect(small.EMBEDDING_MAX_CHARS).toBeLessThan(freshConfig({}).EMBEDDING_MAX_CHARS)
  })

  it('rejects a non-integer or non-positive width, falling back rather than storing NaN', () => {
    expect(freshConfig({ EMBEDDING_DIMENSIONS: 'wide' }).EMBEDDING_DIMENSIONS).toBe(1024)
    expect(freshConfig({ EMBEDDING_DIMENSIONS: '0' }).EMBEDDING_DIMENSIONS).toBe(1024)
    expect(freshConfig({ EMBEDDING_DIMENSIONS: '-5' }).EMBEDDING_DIMENSIONS).toBe(1024)
    expect(freshConfig({ EMBEDDING_DIMENSIONS: '768.5' }).EMBEDDING_DIMENSIONS).toBe(1024)
  })

  it('exposes the self-hosted base URLs when set, undefined otherwise', () => {
    expect(freshConfig({}).EMBEDDINGS_BASE_URL).toBeUndefined()
    expect(
      freshConfig({ EMBEDDINGS_BASE_URL: 'http://embeddings.internal:8080/v1' }).EMBEDDINGS_BASE_URL
    ).toBe('http://embeddings.internal:8080/v1')
    expect(freshConfig({ STT_BASE_URL: 'http://stt.internal:9000/v1' }).STT_BASE_URL).toBe(
      'http://stt.internal:9000/v1'
    )
  })

  it('ai.ts and search.ts read the same width', () => {
    /* eslint-disable @typescript-eslint/no-var-requires */
    const ai = require('@/lib/sermons/ai')
    const search = require('@/lib/sermons/search')
    /* eslint-enable @typescript-eslint/no-var-requires */
    expect(ai.EMBEDDING_DIMENSIONS).toBe(search.EMBEDDING_DIMENSIONS)
  })
})
