/**
 * Scripture inside a church's sermon text, judged like scripture anywhere.
 *
 * A sermon transcript can misquote a verse -- a speech-to-text slip, a
 * paraphrase delivered as a quotation, another translation -- and every
 * sermon passage retrieved for a member is shown to the model as material it
 * may quote. Without this, a verse the model could never invent itself could
 * still reach a member, because the church's text carried it in.
 *
 * Three findings, each of which removes its sentence from what the member's
 * answer can draw on:
 *
 *   NONEXISTENT_REFERENCE  a citation naming a verse the corpus does not have;
 *   UNRESOLVED_CITATION    citation-shaped text naming no book we know;
 *   WORDING_MISMATCH       words presented as a verse that are not its WEB text.
 *
 * "Presented as a verse" has two forms here. A quotation (in marks) sharing a
 * sentence with a citation is judged exactly as verifyResponse judges one in a
 * model answer. Unmarked words are judged only when they recite the verse --
 * see findRecitation -- in the citation's own sentence or the few after it,
 * because a preacher says "Turn to Ephesians 5:25." and recites it next.
 * Commentary that merely talks about a verse is never judged: preachers
 * paraphrase constantly, and that is teaching, not a quotation.
 *
 * Pure: no database, no network, no clock. The caller looks verses up.
 */
import { scanCitations, formatCitation, parseCitations, PLATFORM_CANON, type Citation, type ScanHit } from '@/lib/scripture/citations'
import { type CanonId } from '@/lib/scripture/books'
import { extractQuotes, sentenceRange, quoteMatchesVerse, findRecitation } from '@/lib/scripture/quotes'
import { cutSentencesAt } from '@/lib/scripture/verify'

export type SermonFindingKind = 'WORDING_MISMATCH' | 'NONEXISTENT_REFERENCE' | 'UNRESOLVED_CITATION'

export interface SermonFinding {
  kind: SermonFindingKind
  /** Canonical citation, or the raw text for an unresolved one. */
  citation: string
  /** The words that could not be verified, as written, for the church to find. */
  excerpt: string
  /** Offset inside the sentence to remove. */
  start: number
}

/**
 * How many sentences after a citation may recite it.
 *
 * Two covers "Turn to Ephesians 5:25. Listen to this. Husbands, love your
 * wives..." without reaching so far that unrelated teaching is compared with
 * a verse cited a paragraph earlier.
 */
export const RECITATION_FOLLOWING_SENTENCES = 2

/** Longest excerpt kept for the church's report. */
export const MAX_EXCERPT_CHARS = 300

interface Sentence {
  start: number
  end: number
}

/**
 * Every sentence in `text`, using the same terminators as sentenceRange, so a
 * sentence found here is exactly the one cutSentencesAt removes.
 */
function sentencesOf(text: string): Sentence[] {
  const out: Sentence[] = []
  let start = 0
  while (start < text.length) {
    const r = sentenceRange(text, start)
    if (text.slice(r.start, r.end).trim()) out.push(r)
    if (r.end <= start) break
    start = r.end
  }
  return out
}

function excerptOf(text: string): string {
  const trimmed = text.replace(/\s+/g, ' ').trim()
  return trimmed.length > MAX_EXCERPT_CHARS ? trimmed.slice(0, MAX_EXCERPT_CHARS) : trimmed
}

/** Every citation the scan will want verse text for. */
export function sermonCitations(texts: string[], canon: CanonId = PLATFORM_CANON): Citation[] {
  const out: Citation[] = []
  const seen = new Set<string>()
  for (const text of texts) {
    for (const c of parseCitations(text, canon)) {
      const key = formatCitation(c)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(c)
    }
  }
  return out
}

/** `text` with each citation's own characters blanked, offsets preserved. */
function withoutCitations(text: string, hits: ScanHit[]): string {
  let out = text
  for (const h of hits) {
    out = out.slice(0, h.start) + ' '.repeat(h.end - h.start) + out.slice(h.end)
  }
  return out
}

/**
 * The first unfaithful recitation of any of `citations` in `slice`, or null.
 *
 * A recitation faithful to any one of the cited verses clears the slice: a
 * range citation ("5:22-25") recites whichever verse it recites.
 */
function unfaithfulRecitation(
  slice: string,
  citations: Citation[],
  verses: Map<string, string>
): { citation: string; start: number; end: number; text: string } | null {
  let firstBad: { citation: string; start: number; end: number; text: string } | null = null
  for (const c of citations) {
    const key = formatCitation(c)
    const verse = verses.get(key)
    if (!verse) continue
    const recited = findRecitation(slice, verse)
    if (!recited) continue
    if (quoteMatchesVerse(recited.text, verse)) return null
    if (!firstBad) firstBad = { citation: key, ...recited }
  }
  return firstBad
}

/**
 * What in this sermon text cannot be vouched for.
 *
 * `verses` must come from a lookup that succeeded: a citation absent from it
 * is reported as not existing. A caller whose lookup failed must not call
 * this -- it has no way to tell "not in the corpus" from "not looked up" --
 * and should use stripCitedSentences instead.
 */
export function scanSermonText(
  text: string,
  verses: Map<string, string>,
  canon: CanonId = PLATFORM_CANON
): SermonFinding[] {
  if (!text) return []
  const hits = scanCitations(text, canon)
  if (hits.length === 0) return []

  const findings: SermonFinding[] = []

  for (const hit of hits) {
    if (!hit.resolved) {
      findings.push({ kind: 'UNRESOLVED_CITATION', citation: hit.raw, excerpt: excerptOf(hit.raw), start: hit.start })
      continue
    }
    for (const c of hit.citations) {
      const key = formatCitation(c)
      if (!verses.has(key)) {
        findings.push({ kind: 'NONEXISTENT_REFERENCE', citation: key, excerpt: excerptOf(hit.raw), start: hit.start })
      }
    }
  }

  const quotes = extractQuotes(text)
  const sentences = sentencesOf(text)
  const hitsIn = (s: Sentence) => hits.filter((h) => h.start >= s.start && h.start < s.end)

  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i]
    const own = hitsIn(sentence)
    const resolved = own.filter((h) => h.resolved)
    if (resolved.length === 0) continue

    // Marked quotations in the citation's sentence: the same judgement a
    // model answer gets, nearest citation first.
    const marked = quotes.filter((q) => q.start >= sentence.start && q.start < sentence.end)
    for (const quote of marked) {
      const nearest = resolved.reduce((best, h) =>
        Math.abs(h.start - quote.start) < Math.abs(best.start - quote.start) ? h : best
      )
      const known = nearest.citations.filter((c) => verses.has(formatCitation(c)))
      if (known.length === 0) continue
      const matches = known.some((c) => quoteMatchesVerse(quote.text, verses.get(formatCitation(c)) as string))
      if (!matches) {
        findings.push({
          kind: 'WORDING_MISMATCH',
          citation: formatCitation(known[0]),
          excerpt: excerptOf(quote.text),
          start: quote.start,
        })
      }
    }

    const cited = resolved.flatMap((h) => h.citations)

    // Unmarked recitation in the citation's own sentence. Skipped when the
    // sentence marks its quotation: the marks say where the claimed words
    // are, and the words around them are the preacher's.
    if (marked.length === 0) {
      const slice = withoutCitations(text.slice(sentence.start, sentence.end), own.map((h) => ({
        ...h,
        start: h.start - sentence.start,
        end: h.end - sentence.start,
      })))
      const bad = unfaithfulRecitation(slice, cited, verses)
      if (bad) {
        findings.push({
          kind: 'WORDING_MISMATCH',
          citation: bad.citation,
          excerpt: excerptOf(bad.text),
          start: sentence.start + bad.start,
        })
      }
    }

    // The sentences after it, until the next citation takes over. Marked or
    // not, a following sentence is judged only if it recites the verse:
    // without a citation of its own, a quotation there may be anything.
    for (let k = i + 1; k <= i + RECITATION_FOLLOWING_SENTENCES && k < sentences.length; k++) {
      const next = sentences[k]
      if (hitsIn(next).length > 0) break
      const bad = unfaithfulRecitation(text.slice(next.start, next.end), cited, verses)
      if (bad) {
        findings.push({
          kind: 'WORDING_MISMATCH',
          citation: bad.citation,
          excerpt: excerptOf(bad.text),
          start: next.start + bad.start,
        })
      }
    }
  }

  return findings.sort((a, b) => a.start - b.start)
}

/** `text` with every sentence carrying a finding removed. */
export function redactSermonText(text: string, findings: SermonFinding[]): string {
  if (findings.length === 0) return text
  return cutSentencesAt(text, findings.map((f) => f.start))
}

/**
 * `text` with every sentence that could carry unverified scripture removed:
 * each sentence with anything citation-shaped in it, and the sentences after
 * it that scanSermonText would have checked for a recitation.
 *
 * For when the corpus cannot be read or the scan itself throws. Nothing can
 * be vouched for then, so no scripture in the sermon survives; the preacher's
 * teaching away from any citation still does.
 */
export function stripCitedSentences(text: string, canon: CanonId = PLATFORM_CANON): string {
  const hits = scanCitations(text, canon)
  if (hits.length === 0) return text
  const sentences = sentencesOf(text)
  const cuts: number[] = []
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i]
    if (!hits.some((h) => h.start >= s.start && h.start < s.end)) continue
    for (let k = i; k <= i + RECITATION_FOLLOWING_SENTENCES && k < sentences.length; k++) {
      cuts.push(sentences[k].start)
    }
  }
  return cutSentencesAt(text, cuts)
}

/** A finding as stored on one chunk. */
export interface ChunkFinding {
  kind: SermonFindingKind
  citation: string
  excerpt: string
  /**
   * Offset into the chunk's content of the sentence to remove. Chunk content
   * never changes after it is written -- re-embedding replaces the rows -- so
   * a stored offset stays valid for the row it is stored on.
   */
  at: number
}

/**
 * Findings for each chunk, by ordinal.
 *
 * The whole transcript is scanned when it is available, because chunks are
 * cut by length, not by meaning: "Turn to Ephesians 5:25." can end one chunk
 * and its recitation begin the next, and a chunk scanned alone would never
 * see the pair. Chunks are located in the transcript by content, in order, as
 * chunkTranscript produced them from the whitespace-normalised text. A
 * finding belongs to every chunk its sentence overlaps.
 *
 * When there is no transcript, or a chunk cannot be located in it (chunks
 * written by another pipeline with its own normalisation), each chunk is
 * scanned alone. That still catches everything inside a chunk; say so rather
 * than guess at offsets.
 */
export function planChunkFindings(
  transcript: string | null,
  chunks: Array<{ ordinal: number; content: string }>,
  verses: Map<string, string>,
  canon: CanonId = PLATFORM_CANON
): Map<number, ChunkFinding[]> {
  const out = new Map<number, ChunkFinding[]>()
  for (const c of chunks) out.set(c.ordinal, [])

  const perChunk = () => {
    for (const c of chunks) {
      out.set(
        c.ordinal,
        scanSermonText(c.content, verses, canon).map((f) => ({
          kind: f.kind,
          citation: f.citation,
          excerpt: f.excerpt,
          at: f.start,
        }))
      )
    }
    return out
  }

  if (!transcript) return perChunk()
  const normalised = transcript.replace(/\s+/g, ' ').trim()

  const located: Array<{ ordinal: number; start: number; end: number }> = []
  let from = 0
  for (const c of chunks) {
    const at = normalised.indexOf(c.content, from)
    if (at === -1) return perChunk()
    located.push({ ordinal: c.ordinal, start: at, end: at + c.content.length })
    // Chunks overlap, so the next one starts before this one ends.
    from = at + 1
  }

  for (const f of scanSermonText(normalised, verses, canon)) {
    const sentence = sentenceRange(normalised, f.start)
    for (const c of located) {
      if (sentence.end <= c.start || sentence.start >= c.end) continue
      // The sentence's first character inside this chunk: cutting there
      // removes the part of the sentence this chunk holds, even when the
      // sentence began in the chunk before.
      out.get(c.ordinal)!.push({
        kind: f.kind,
        citation: f.citation,
        excerpt: f.excerpt,
        at: Math.max(sentence.start, c.start) - c.start,
      })
    }
  }
  return out
}
