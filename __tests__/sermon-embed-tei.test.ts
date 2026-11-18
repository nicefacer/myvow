/**
 * The self-hosted embedding path (Text Embeddings Inference).
 *
 * With EMBEDDINGS_BASE_URL set, embed() calls TEI's native POST /embed and
 * trusts its input-order response. These pin the request shape and the two
 * failure modes that would otherwise corrupt the index silently: a batch that
 * comes back the wrong length, and a vector of the wrong width.
 *
 * The module reads EMBEDDINGS_BASE_URL at import, so each case re-imports it
 * under a controlled fetch and environment.
 */
export {}

const BASE = 'http://embeddings.test:8081'

function loadAdapterWith(fetchImpl: jest.Mock, dims = 384) {
  const priorBase = process.env.EMBEDDINGS_BASE_URL
  const priorDims = process.env.EMBEDDING_DIMENSIONS
  process.env.EMBEDDINGS_BASE_URL = BASE
  process.env.EMBEDDING_DIMENSIONS = String(dims)
  const priorFetch = globalThis.fetch
  ;(globalThis as unknown as { fetch: unknown }).fetch = fetchImpl

  let adapter: typeof import('@/lib/sermons/ai').sermonAiAdapter
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    adapter = require('@/lib/sermons/ai').sermonAiAdapter
  })

  const restore = () => {
    if (priorBase === undefined) delete process.env.EMBEDDINGS_BASE_URL
    else process.env.EMBEDDINGS_BASE_URL = priorBase
    if (priorDims === undefined) delete process.env.EMBEDDING_DIMENSIONS
    else process.env.EMBEDDING_DIMENSIONS = priorDims
    ;(globalThis as unknown as { fetch: unknown }).fetch = priorFetch
  }
  return { adapter: adapter!, restore }
}

const vec = (fill: number, n = 384) => new Array(n).fill(fill)

function okResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body, text: async () => '' }
}

describe('TEI embed()', () => {
  it('posts inputs to the native /embed route and returns vectors in order', async () => {
    const fetchMock = jest.fn(async () => okResponse([vec(0.1), vec(0.2)]))
    const { adapter, restore } = loadAdapterWith(fetchMock)
    try {
      const out = await adapter.embed(['first', 'second'])
      expect(out).toHaveLength(2)
      expect(out[0][0]).toBe(0.1)
      expect(out[1][0]).toBe(0.2)

      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }]
      expect(url).toBe(`${BASE}/embed`)
      const sent = JSON.parse(init.body)
      expect(sent).toEqual({ inputs: ['first', 'second'], normalize: true, truncate: false })
    } finally {
      restore()
    }
  })

  it('returns nothing and calls nobody for an empty batch', async () => {
    const fetchMock = jest.fn()
    const { adapter, restore } = loadAdapterWith(fetchMock)
    try {
      expect(await adapter.embed([])).toEqual([])
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      restore()
    }
  })

  it('throws, rather than misaligning, when the server returns the wrong count', async () => {
    const fetchMock = jest.fn(async () => okResponse([vec(0.1)]))
    const { adapter, restore } = loadAdapterWith(fetchMock)
    try {
      await expect(adapter.embed(['a', 'b'])).rejects.toThrow(/1 of 2/)
    } finally {
      restore()
    }
  })

  it('throws when a vector is the wrong width for the column', async () => {
    const fetchMock = jest.fn(async () => okResponse([vec(0.1, 768)]))
    const { adapter, restore } = loadAdapterWith(fetchMock, 384)
    try {
      await expect(adapter.embed(['a'])).rejects.toThrow(/384 dimensions, got 768/)
    } finally {
      restore()
    }
  })

  // The whole point of truncate: false. With truncation on, text past the
  // model's window is clipped and embedded anyway -- a valid-looking vector
  // for the first part of a passage, the full passage stored beside it, and
  // the tail unsearchable with nothing to show it happened. These two pin the
  // guarantee that no text is ever silently dropped from a vector.
  it('REGRESSION: never asks the server to truncate', async () => {
    const fetchMock = jest.fn(async () => okResponse([vec(0.1)]))
    const { adapter, restore } = loadAdapterWith(fetchMock)
    try {
      await adapter.embed(['a passage'])
      const [, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }]
      expect(JSON.parse(init.body).truncate).toBe(false)
    } finally {
      restore()
    }
  })

  it('REGRESSION: refuses an over-budget passage before sending anything', async () => {
    const fetchMock = jest.fn(async () => okResponse([vec(0.1)]))
    const { adapter, restore } = loadAdapterWith(fetchMock)
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { EMBEDDING_MAX_CHARS } = require('@/lib/sermons/embedding-config')
      const tooLong = 'x'.repeat(EMBEDDING_MAX_CHARS + 1)

      await expect(adapter.embed(['fine', tooLong])).rejects.toThrow(/embedding budget/)
      // Nothing was sent: a half-embedded batch would leave some passages
      // searchable and some not, with no record of which.
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      restore()
    }
  })

  it('surfaces an HTTP error from the embeddings server with its status', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: false,
      status: 502,
      json: async () => ({}),
      text: async () => 'bad gateway',
    }))
    const { adapter, restore } = loadAdapterWith(fetchMock)
    try {
      await expect(adapter.embed(['a'])).rejects.toThrow(/HTTP 502/)
    } finally {
      restore()
    }
  })
})
