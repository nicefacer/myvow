/**
 * The verdict on one response's scripture, and the surgery when it fails.
 *
 * Two things changed after the first version shipped. It scanned five
 * hand-listed fields while the client rendered twelve, so a citation in
 * next_steps or acknowledgement was never looked at. And it "sanitised" by
 * deleting the canonical citation string, which left "1Co 13:4" and its
 * invented quote sitting in the stored record after being flagged.
 *
 * So: walk every string in the object, and cut by position.
 *
 * Pure: no database, no network, no clock. The caller looks verses up and
 * passes them in.
 */
import { scanCitations, formatCitation, type ScanHit, type Citation } from '@/lib/scripture/citations'
import {
  extractQuotes,
  sentenceRange,
  quoteMatchesVerse,
  normaliseApostrophes,
} from '@/lib/scripture/quotes'

export type ViolationKind =
  | 'unlisted_citation'
  | 'wording_mismatch'
  | 'unresolved_citation'
  | 'unlisted_sermon_source'

export interface Violation {
  kind: ViolationKind
  /**
   * Canonical citation, the raw text for an unresolved one, or the cited
   * sermon label for an unlisted sermon source.
   */
  citation: string
  /** Dotted path to the string it was found in, e.g. "next_steps.1". */
  field: string
  start: number
  end: number
  /**
   * True when a mismatched quotation repeats this turn's sermon text word for
   * word: the misquote is the church's, not the model's. It is cut all the
   * same -- this only tells whoever reads the event where the bad wording came
   * from, so a transcript can be corrected rather than a prompt.
   */
  echoesSermon?: boolean
}

export interface VerifyInput {
  response: unknown
  allowlist: string[]
  verses: Map<string, string>
  /**
   * This turn's retrieved sermon text, after screening.
   *
   * It grants no exemption. It once did: a quote found verbatim in it was
   * taken as the pastor's own words and never judged, so a misquoted verse
   * inside a sermon passed precisely because it was in the sermon. What
   * separates the pastor's commentary from scripture is now the same rule for
   * everyone -- a quotation with no citation in its sentence is not a claim
   * about scripture and is not judged; one that shares a sentence with a
   * citation is judged against that verse, whoever first said it.
   *
   * It is used only to label a mismatch as echoing the sermon (see
   * Violation.echoesSermon).
   */
  sermonText?: string
  /**
   * The sermon labels this turn's retrieval actually returned
   * (sermonSourceLabels in src/lib/sermons/grounding.ts).
   *
   * Anything cited in `sermon_sources` and not in here is a sermon nobody
   * preached, or a real preacher's name on a sermon they never gave. The
   * schema enum already makes that unrepresentable at generation time; this is
   * the second line, exactly as the corpus wording check sits behind the
   * citation enum. Omitted means nothing was retrieved, and so nothing is
   * citable -- the same fail-closed reading as an empty allowlist.
   */
  sermonSources?: string[]
}

export interface VerifyResult {
  ok: boolean
  violations: Violation[]
}

/**
 * The paths the citation scan never reads.
 *
 * `extracted_facts.*.sourceMessage` is a verbatim quote of the user. Scanning
 * it would flag a woman for the verse her husband quoted at her.
 *
 * A `sermon_sources` entry is a sermon's own name, not a claim about what a
 * verse says, and it is checked far more strictly elsewhere: byte-for-byte
 * against what retrieval returned. Scanning it as well would drop a
 * legitimately titled sermon -- "Hope in Romans 8:28" cites nothing, but
 * reads to the scanner exactly like a citation of a verse that may not be on
 * this turn's allowlist.
 */
const SKIP_PATH = /^(?:extracted_facts\.[^.]+\.sourceMessage|sermon_sources\.\d+)$/

function* walkStrings(node: unknown, path: string[] = []): Generator<{ path: string; value: string }> {
  if (typeof node === 'string') {
    const joined = path.join('.')
    if (!SKIP_PATH.test(joined)) yield { path: joined, value: node }
    return
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) yield* walkStrings(node[i], [...path, String(i)])
    return
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) yield* walkStrings(v, [...path, k])
  }
}

/**
 * The resolved citations whose span begins inside [start, end).
 */
function citationsInRange(hits: ScanHit[], start: number, end: number): ScanHit[] {
  return hits.filter((h) => h.resolved && h.start >= start && h.start < end)
}

/**
 * Sermons cited that this turn's retrieval did not return.
 *
 * Exact match, deliberately: a near miss is how a misattribution looks. The
 * label is built in one place for both sides of this comparison
 * (sermonSourceLabels), so an entry differing by a character is a sermon name
 * the model wrote rather than copied.
 *
 * The violation is addressed to the array index, which is all
 * sanitiseResponse needs to drop that one entry and keep the rest.
 */
function sermonSourceViolations(response: unknown, permitted: Set<string>): Violation[] {
  if (!response || typeof response !== 'object') return []
  const cited = (response as Record<string, unknown>).sermon_sources
  if (!Array.isArray(cited)) return []

  const out: Violation[] = []
  cited.forEach((entry, i) => {
    if (typeof entry !== 'string') return
    if (permitted.has(entry)) return
    out.push({
      kind: 'unlisted_sermon_source',
      citation: entry,
      field: `sermon_sources.${i}`,
      start: 0,
      end: entry.length,
    })
  })
  return out
}

export function verifyResponse(input: VerifyInput): VerifyResult {
  const permitted = new Set(input.allowlist)
  const sermon = normaliseApostrophes(input.sermonText ?? '').toLowerCase()
  const violations: Violation[] = sermonSourceViolations(
    input.response,
    new Set(input.sermonSources ?? [])
  )

  for (const { path, value } of walkStrings(input.response)) {
    const hits = scanCitations(value)

    for (const hit of hits) {
      if (!hit.resolved) {
        violations.push({
          kind: 'unresolved_citation',
          citation: hit.raw,
          field: path,
          start: hit.start,
          end: hit.end,
        })
        continue
      }
      for (const c of hit.citations) {
        const key = formatCitation(c)
        if (!permitted.has(key)) {
          violations.push({
            kind: 'unlisted_citation',
            citation: key,
            field: path,
            start: hit.start,
            end: hit.end,
          })
        }
      }
    }

    for (const quote of extractQuotes(value)) {
      const sentence = sentenceRange(value, quote.start)
      const nearby = citationsInRange(hits, sentence.start, sentence.end)
      // A quote with no citation anywhere in its sentence is a suggested
      // script, an aside, or the pastor's own words -- not a claim about
      // scripture. That is the whole of the pastor's exemption. A quotation
      // beside a citation is judged even when it is a sermon title or the
      // pastor's commentary, because position is all a reader has to go on
      // and it reads as the verse; the sermon grounding tells the model to
      // give the pastor's words a sentence of their own for that reason.
      // Requiring the citation to come first instead would mean reversing
      // the word order defeated the whole check.
      if (nearby.length === 0) continue

      const nearest = nearby.reduce((best, h) =>
        Math.abs(h.start - quote.start) < Math.abs(best.start - quote.start) ? h : best
      )

      const known = nearest.citations.filter((c) => input.verses.has(formatCitation(c)))
      // No verse text means the question cannot be asked. The allowlist check
      // above still governs.
      if (known.length === 0) continue

      const matches = known.some((c) =>
        quoteMatchesVerse(quote.text, input.verses.get(formatCitation(c)) as string)
      )
      if (!matches) {
        // Apostrophes normalised on both sides: a transcript typed with one
        // form and a model quoting it with the other is still the same words.
        const echoesSermon =
          sermon.length > 0 && sermon.includes(normaliseApostrophes(quote.text).toLowerCase())
        violations.push({
          kind: 'wording_mismatch',
          citation: formatCitation(known[0]),
          field: path,
          start: quote.start,
          end: quote.end,
          ...(echoesSermon ? { echoesSermon: true } : {}),
        })
      }
    }
  }

  return { ok: violations.length === 0, violations }
}

/**
 * Closing quote and bracket characters that can trail a sentence terminator.
 *
 * The terminator sits inside the closing mark -- `He said "run."` ends its
 * sentence at the period, one character before the `"`. Cutting only up to
 * the terminator leaves that quote mark stranded in the sanitised text.
 *
 * Every closing mark extractQuotes accepts is here, built from codepoints
 * (right double, right single, fullwidth double, fullwidth single, right
 * guillemet) because literal and escaped non-ASCII are both transliterated
 * when files are written in this repository.
 */
const TRAILING_CLOSERS = new Set([
  '"', "'", ')', ']', '}', '`',
  ...[0x201d, 0x2019, 0xff02, 0xff07, 0x00bb].map((code) => String.fromCharCode(code)),
])

/** `end`, advanced past any closing quote/bracket characters sitting right after it. */
function extendPastClosers(text: string, end: number): number {
  let out = end
  while (out < text.length && TRAILING_CLOSERS.has(text[out])) out++
  return out
}

/** Cuts the sentences containing each violation out of one string. */
function cutSentences(text: string, vios: Violation[]): string {
  return cutSentencesAt(text, vios.map((v) => v.start))
}

/**
 * Cuts the sentence containing each offset out of `text`.
 *
 * Shared with sermon screening so a misquote in a sermon is removed by the
 * same surgery as a misquote in a model answer, closing quote mark and all.
 */
export function cutSentencesAt(text: string, offsets: number[]): string {
  if (offsets.length === 0) return text
  const ranges = offsets
    .map((offset) => {
      const r = sentenceRange(text, offset)
      return { start: r.start, end: extendPastClosers(text, r.end) }
    })
    .sort((a, b) => a.start - b.start)

  let out = ''
  let cursor = 0
  for (const r of ranges) {
    if (r.end <= cursor) continue
    if (r.start > cursor) out += text.slice(cursor, r.start)
    cursor = r.end
  }
  out += text.slice(cursor)
  return out.replace(/\s{2,}/g, ' ').trim()
}

function rebuild(
  node: unknown,
  path: string[],
  byField: Map<string, Violation[]>,
  permitted: Set<string>
): unknown {
  const joined = path.join('.')

  if (typeof node === 'string') {
    const vios = byField.get(joined)
    return vios ? cutSentences(node, vios) : node
  }

  if (Array.isArray(node)) {
    const out: unknown[] = []
    for (let i = 0; i < node.length; i++) {
      const childPath = [...path, String(i)]
      // An array item carrying a violation is dropped whole. Half a step is
      // worse than no step.
      if (byField.has(childPath.join('.'))) continue
      out.push(rebuild(node[i], childPath, byField, permitted))
    }
    return out
  }

  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(node)) {
      if (k === 'scripture_references' && Array.isArray(v)) {
        out[k] = v.filter((entry) => typeof entry === 'string' && permitted.has(entry))
        continue
      }
      out[k] = rebuild(v, [...path, k], byField, permitted)
    }
    return out
  }

  return node
}

/**
 * Removes what could not be vouched for, and keeps the rest.
 *
 * The pastoral guidance stands: discarding a whole answer would punish someone
 * in distress for a model error, and the guidance is what they came for.
 */
export function sanitiseResponse(
  response: unknown,
  violations: Violation[],
  allowlist: string[] = []
): unknown {
  if (violations.length === 0) return response
  const byField = new Map<string, Violation[]>()
  for (const v of violations) {
    const list = byField.get(v.field) ?? []
    list.push(v)
    byField.set(v.field, list)
  }
  return rebuild(response, [], byField, new Set(allowlist))
}

/** Every resolved citation anywhere in the response. */
export function citationsIn(response: unknown): Citation[] {
  const out: Citation[] = []
  const seen = new Set<string>()
  for (const { value } of walkStrings(response)) {
    for (const hit of scanCitations(value)) {
      for (const c of hit.citations) {
        const key = formatCitation(c)
        if (seen.has(key)) continue
        seen.add(key)
        out.push(c)
      }
    }
  }
  return out
}

/**
 * Removes every sentence containing anything citation-shaped.
 *
 * The last resort, for when the verifier itself throws. We cannot say which
 * citations were sound, so none of them survive -- blunt on purpose, because
 * the alternative is sending scripture nothing checked.
 */
export function stripAllCitationSentences(response: unknown): unknown {
  const byField = new Map<string, Violation[]>()
  for (const { path, value } of walkStrings(response)) {
    const vios: Violation[] = scanCitations(value).map((hit) => ({
      kind: 'unresolved_citation' as const,
      citation: hit.raw,
      field: path,
      start: hit.start,
      end: hit.end,
    }))
    if (vios.length > 0) byField.set(path, vios)
  }
  if (byField.size === 0) return response
  return rebuild(response, [], byField, new Set<string>())
}
