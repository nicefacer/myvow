/**
 * @jest-environment node
 */
jest.mock('@/lib/ai/together', () => ({ restoreModel: jest.fn(), RESTORE_8B: 'myvow-restore-8b' }))

import {
  buildWebContext,
  gatherWebContext,
  normaliseResults,
  scrubQuery,
  searxngBase,
  searxngSearch,
  webSearchEnabled,
} from '@/lib/chatrestore/web-search'
import { WEB_CONTEXT_TAG } from '@/lib/ai-prompt-config'

/**
 * Web search runs through our own SearXNG instance -- open source, no key, no
 * fee -- and is on by default whenever SEARXNG_URL is set. What has to hold:
 * the member's words never go to the search engines, results are fenced as
 * data, and the answer can cite only pages the search returned.
 */
const ON = { SEARXNG_URL: 'http://localhost:8888/' } as unknown as NodeJS.ProcessEnv

describe('webSearchEnabled', () => {
  it('is on whenever an instance is configured', () => {
    expect(webSearchEnabled(ON)).toBe(true)
  })
  it('is off without an instance, or when switched off', () => {
    expect(webSearchEnabled({} as NodeJS.ProcessEnv)).toBe(false)
    expect(webSearchEnabled({ ...ON, CHATRESTORE_WEB_SEARCH: 'OFF' })).toBe(false)
  })
  // A typo in the env must switch search off, not send queries somewhere odd.
  it('is off for an unusable URL', () => {
    expect(webSearchEnabled({ SEARXNG_URL: 'not a url' } as unknown as NodeJS.ProcessEnv)).toBe(false)
    expect(webSearchEnabled({ SEARXNG_URL: 'file:///etc/passwd' } as unknown as NodeJS.ProcessEnv)).toBe(false)
  })
})

describe('searxngBase', () => {
  it('drops the trailing slash and keeps a path prefix', () => {
    expect(searxngBase(ON)).toBe('http://localhost:8888')
    expect(searxngBase({ SEARXNG_URL: 'https://search.internal/searx/' } as unknown as NodeJS.ProcessEnv)).toBe(
      'https://search.internal/searx'
    )
  })
})

describe('scrubQuery', () => {
  it('removes contact details and long numbers', () => {
    expect(scrubQuery('legal separation texas jane@doe.com 555-123-4567 case 20419')).toBe(
      'legal separation texas case'
    )
  })
  it('caps the length and rejects what is left empty', () => {
    expect(scrubQuery('a'.repeat(500))!.length).toBe(120)
    expect(scrubQuery('  @@ ')).toBeNull()
    expect(scrubQuery(null)).toBeNull()
  })
})

describe('normaliseResults', () => {
  it('keeps https pages, strips markup, drops duplicates', () => {
    // SearXNG's JSON format: { results: [{ title, url, content, engine }] }
    const results = normaliseResults({
      results: [
        { title: '<b>Separation</b> in Texas', url: 'https://example.org/a', content: 'What <em>it</em> means' },
        { title: 'dup', url: 'https://example.org/a', content: '' },
        { title: 'plain http', url: 'http://example.org/b', content: '' },
        { title: 'broken', url: 'not a url' },
      ],
    })
    expect(results).toEqual([
      { title: 'Separation in Texas', url: 'https://example.org/a', snippet: 'What it means' },
    ])
  })
  it('returns nothing for an unexpected body', () => {
    expect(normaliseResults({})).toEqual([])
  })
})

describe('buildWebContext', () => {
  it('fences the results and names the citable URLs', () => {
    const ctx = buildWebContext([{ title: 'T', url: 'https://example.org/a', snippet: 's' }])
    expect(ctx.block.startsWith(`<${WEB_CONTEXT_TAG}>`)).toBe(true)
    expect(ctx.block).toContain('URL: https://example.org/a')
    expect(ctx.urls).toEqual(['https://example.org/a'])
  })
})

describe('searxngSearch', () => {
  it('asks our own instance for JSON with strict safe search, and sends only the query', async () => {
    const fetchImpl = jest.fn(async () => new Response(JSON.stringify({ results: [] }), { status: 200 }))
    await searxngSearch('marriage retreat ohio', fetchImpl as unknown as typeof fetch, ON)
    const [url] = fetchImpl.mock.calls[0] as unknown as [string]
    expect(url).toBe(
      'http://localhost:8888/search?q=marriage%20retreat%20ohio&format=json&safesearch=2&language=en'
    )
  })

  // SearXNG answers 403 when the JSON format is not enabled in settings.yml.
  it('throws on a refused request so the caller falls back to no results', async () => {
    const fetchImpl = jest.fn(async () => new Response('Forbidden', { status: 403 }))
    await expect(searxngSearch('q', fetchImpl as unknown as typeof fetch, ON)).rejects.toThrow(/403/)
  })

  it('does nothing without an instance', async () => {
    const fetchImpl = jest.fn()
    expect(await searxngSearch('q', fetchImpl as unknown as typeof fetch, {} as NodeJS.ProcessEnv)).toEqual([])
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('gatherWebContext', () => {
  it('never sends the member message itself to the search', async () => {
    const message = 'My husband Tom left our house on Elm Street. What does legal separation mean in Ohio?'
    const search = jest.fn(async () => [{ title: 'T', url: 'https://example.org/a', snippet: 's' }])
    const ctx = await gatherWebContext(message, {
      env: ON,
      plan: async () => 'legal separation meaning ohio',
      search,
    })
    expect(search).toHaveBeenCalledWith('legal separation meaning ohio')
    expect(ctx.urls).toEqual(['https://example.org/a'])
  })

  it('does nothing when the planner says no search is needed', async () => {
    const search = jest.fn()
    expect(await gatherWebContext('I feel so alone', { env: ON, plan: async () => null, search })).toEqual({
      block: '',
      urls: [],
    })
    expect(search).not.toHaveBeenCalled()
  })

  it('does nothing when switched off', async () => {
    const plan = jest.fn()
    await gatherWebContext('anything', { env: {} as NodeJS.ProcessEnv, plan })
    expect(plan).not.toHaveBeenCalled()
  })

  it('fails to no results, never to a failed turn', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const ctx = await gatherWebContext('x', {
      env: ON,
      plan: async () => 'q',
      search: async () => {
        throw new Error('timeout')
      },
    })
    expect(ctx).toEqual({ block: '', urls: [] })
    spy.mockRestore()
  })
})
