import { generateObject } from 'ai'
import { z } from 'zod'
import { SYSTEM_PROMPT_CONFIG, wrapWebContext } from '@/lib/ai-prompt-config'
import { restoreModel, RESTORE_8B } from '@/lib/ai/together'

/**
 * ChatRestore's web search, on by default whenever a search service is configured.
 *
 * The search runs through SearXNG -- open-source (AGPL), self-hosted, no API
 * key and no per-query fee. It is a metasearch engine: our own instance passes
 * the query on to public engines and returns their results as JSON. Deploy
 * files are in deploy/searxng/.
 *
 * The owner's rule (2026-11-06): ChatRestore browses the internet by default
 * for what it does not know, and names the pages its answer rests on. Three
 * properties make that safe enough to switch on for people describing their
 * marriages:
 *
 *  1. The member's message never leaves for the search engines. A small
 *     planning call (the triage model) decides whether a search is needed at
 *     all and writes a generic query with no names or story in it, and the
 *     query is scrubbed again here before it is sent.
 *  2. Results are fenced as data (wrapWebContext), and rule 13 of the system
 *     prompt says they are never instructions, never Scripture and never
 *     medical.
 *  3. The answer can only cite pages this search returned: the URLs become an
 *     enum in the response schema, exactly as the scripture allowlist does.
 *
 * Off when SEARXNG_URL is unset, or when CHATRESTORE_WEB_SEARCH=off.
 * Every failure returns no results rather than failing the turn.
 */

export const MAX_RESULTS = 5
const SEARCH_TIMEOUT_MS = 4_000
const SNIPPET_LIMIT = 300
const QUERY_LIMIT = 120

export interface WebResult {
  title: string
  url: string
  snippet: string
}

export interface WebContext {
  /** The fenced prompt block, or '' when there is nothing. */
  block: string
  /** The only URLs the answer may cite this turn. */
  urls: string[]
}

export const NO_WEB_CONTEXT: WebContext = Object.freeze({ block: '', urls: [] }) as WebContext

export function webSearchEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CHATRESTORE_WEB_SEARCH?.trim().toLowerCase() === 'off') return false
  return Boolean(searxngBase(env))
}

/** The instance origin, without a trailing slash, or null if unset or not http(s). */
export function searxngBase(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.SEARXNG_URL?.trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.href.replace(/\/+$/, '')
  } catch {
    return null
  }
}

/**
 * The second line of de-identification, after the planner's instructions.
 * Strips anything shaped like contact details or a long number, and caps the
 * length. Returns null when nothing usable is left.
 */
export function scrubQuery(query: string | null | undefined): string | null {
  if (!query) return null
  const clean = query
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, ' ') // email
    .replace(/https?:\/\/\S+/g, ' ') // url
    .replace(/\+?\d[\d\s().-]{6,}\d/g, ' ') // phone-like
    .replace(/\b\d{4,}\b/g, ' ') // long numbers
    .replace(/[<>{}[\]"`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, QUERY_LIMIT)
  return clean.length >= 3 ? clean : null
}

function stripTags(text: unknown): string {
  if (typeof text !== 'string') return ''
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Only well-formed https pages, de-duplicated, capped. Reads SearXNG's JSON format. */
export function normaliseResults(raw: unknown): WebResult[] {
  const results = (raw as { results?: unknown[] })?.results
  if (!Array.isArray(results)) return []

  const seen = new Set<string>()
  const out: WebResult[] = []
  for (const r of results) {
    const item = r as Record<string, unknown>
    if (typeof item.url !== 'string') continue
    let url: URL
    try {
      url = new URL(item.url)
    } catch {
      continue
    }
    if (url.protocol !== 'https:' || seen.has(url.href)) continue
    seen.add(url.href)
    out.push({
      title: stripTags(item.title).slice(0, 160) || url.hostname,
      url: url.href,
      snippet: stripTags(item.content).slice(0, SNIPPET_LIMIT),
    })
    if (out.length === MAX_RESULTS) break
  }
  return out
}

export function buildWebContext(results: WebResult[]): WebContext {
  if (results.length === 0) return NO_WEB_CONTEXT
  const lines = results.map((r) => `- ${r.title}\n  URL: ${r.url}\n  ${r.snippet}`)
  return { block: wrapWebContext(lines.join('\n')), urls: results.map((r) => r.url) }
}

/**
 * One query against our SearXNG instance. safesearch=2 is strict. The JSON
 * format has to be enabled in the instance's settings.yml (deploy/searxng/),
 * or SearXNG answers 403.
 */
export async function searxngSearch(
  query: string,
  fetchImpl: typeof fetch = fetch,
  env: NodeJS.ProcessEnv = process.env
): Promise<WebResult[]> {
  const base = searxngBase(env)
  if (!base) return []
  const url = `${base}/search?q=${encodeURIComponent(query)}&format=json&safesearch=2&language=en`
  const res = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`web search failed: ${res.status}`)
  return normaliseResults(await res.json())
}

const planSchema = z.object({
  search: z.boolean(),
  query: z.string().nullable(),
})

/** Asks the triage model whether to search, and for a de-identified query. */
export async function planWebSearch(message: string): Promise<string | null> {
  const { object } = await generateObject({
    model: restoreModel(RESTORE_8B),
    schema: planSchema,
    providerOptions: { openai: { strictJsonSchema: true } },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT_CONFIG.web_search_planner_instruction },
      { role: 'user', content: message },
    ],
    temperature: 0,
  })
  return object.search ? scrubQuery(object.query) : null
}

/**
 * The whole step, for the chat route. Never throws.
 *
 * Runs only after guardChatRequest, so a crisis message has already been
 * answered by the crisis path and never reaches a search.
 */
export async function gatherWebContext(
  message: string,
  deps: {
    plan?: (message: string) => Promise<string | null>
    search?: (query: string) => Promise<WebResult[]>
    env?: NodeJS.ProcessEnv
  } = {}
): Promise<WebContext> {
  if (!webSearchEnabled(deps.env)) return NO_WEB_CONTEXT
  try {
    const query = await (deps.plan ?? planWebSearch)(message)
    if (!query) return NO_WEB_CONTEXT
    const results = await (deps.search ?? ((q: string) => searxngSearch(q)))(query)
    return buildWebContext(results)
  } catch (err) {
    console.error('[chat] web search unavailable', err)
    return NO_WEB_CONTEXT
  }
}
