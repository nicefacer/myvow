/**
 * Finding scripture citations in text.
 *
 * Anchor-first, deliberately. Three earlier versions of this file drove a
 * single regex at the whole grammar, and every one of them disagreed with
 * normaliseCitation somewhere: "First Corinthians 13:4" scanned to nothing,
 * "1Co 13:4" evaded the guardrail entirely, "1Jn 4:8" was checked against the
 * wrong book. The disagreement was the bug, not any particular spelling, so
 * the fix is to stop having two things decide.
 *
 * Now: find every chapter:verse anchor, walk backwards for the book phrase,
 * and hand that phrase to resolveBook, which is the only authority on what a
 * book is called. A candidate that fails to resolve cannot hide a later
 * citation, because each anchor is found independently of the last.
 *
 * Pure: no database, no network, no clock.
 */
import { resolveBook, type CanonId } from '@/lib/scripture/books'

/**
 * The canon a scan assumes when the caller has not said.
 *
 * Every exported function here takes a canon and defaults to this. The default
 * exists because these functions are called from the answer path, the sermon
 * scan and the allowlist, and Phase B Task 7 is what threads the owner's canon
 * through them; until then the platform's own corpus is the Protestant WEB and
 * this preserves today's behaviour exactly.
 *
 * resolveBook itself has NO default, deliberately. A default belongs at the
 * edge, where it is one named constant a reader can find, and not in the
 * resolver, where it would be invisible at every call site.
 */
export const PLATFORM_CANON: CanonId = 'PROTESTANT'

export interface Citation {
  book: string
  chapter: number
  verse: number
}

export interface ScanHit {
  /** Every verse the reference names, with ranges and lists expanded. */
  citations: Citation[]
  /** Offsets of the whole citation including the book phrase, so a caller can cut by index. */
  start: number
  end: number
  /** The text exactly as written. */
  raw: string
  /**
   * False means citation-shaped text naming no book we recognise -- "Genesys
   * 1:1". Model output must treat that as a violation rather than ignore it,
   * which is why it is reported instead of dropped.
   */
  resolved: boolean
}

export function formatCitation(c: Citation): string {
  return `${c.book} ${c.chapter}:${c.verse}`
}

/**
 * chapter:verse, plus any ranges and comma lists hanging off it.
 *
 * The range/list alternatives refuse a trailing number that is itself
 * followed by a colon -- otherwise "13:4-13:7" reads its tail as "through
 * verse 13", because the second "13" (a chapter number) is consumed as a
 * verse before the ":7" ever gets a look.
 */
const ANCHOR_RE = /(\d{1,3}):(\d{1,3})((?:\s*[-\u2013]\s*\d{1,3}(?!\s*:)|\s*,\s*\d{1,3}(?!\s*:))*)/g

/**
 * A token that could belong to a book phrase: a word, or a numeric ordinal.
 *
 * The `i` flag is load-bearing, not cosmetic: without it, the st/nd/rd suffix
 * only matches lowercase, so "1ST John 4:8" tokenises as "1" + "ST" instead of
 * "1ST", the anchor-first scan falls through to the shorter phrase, and the
 * citation resolves to John instead of 1 John.
 */
const TOKEN_RE = /\d{1,3}(?:st|nd|rd)?|[A-Za-z][A-Za-z.]*/gi

/** "the Gospel of John" is four tokens. Nothing legitimate is longer. */
const MAX_BOOK_TOKENS = 4

/** A range must not expand without bound. */
const MAX_VERSES_PER_CITATION = 50

/** Prefixes people write before a book name, which resolveBook does not know. */
const PREFIX_RE = /^(?:the\s+)?(?:gospel|book|epistle|letter)\s+of\s+/i

/**
 * Capitalised words that precede a number without naming a book.
 *
 * "Meet him Tuesday 7:30" is an appointment, not Tuesday chapter 7. These
 * cost a real action step when treated as scripture, because next_steps and
 * practical_assignment are exactly where a time and a weekday appear.
 */
const NEVER_A_BOOK = new Set([
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
  'hotline', 'room', 'suite', 'session', 'chapter', 'verse', 'page', 'line',
])

/** Psalms has the most chapters of any book, at 150. */
const MAX_CHAPTER = 150
/** Psalm 119 is the longest chapter, at 176 verses. */
const MAX_VERSE = 176

interface Token {
  text: string
  start: number
  end: number
}

/** Word-ish tokens in the 80 characters before `index`, with absolute offsets. */
function tokensBefore(text: string, index: number): Token[] {
  const from = Math.max(0, index - 80)
  const region = text.slice(from, index)
  const out: Token[] = []
  for (const m of region.matchAll(TOKEN_RE)) {
    out.push({ text: m[0], start: from + m.index, end: from + m.index + m[0].length })
  }
  return out
}

/**
 * True when these tokens are separated by nothing but whitespace.
 *
 * Tokens are collected by regex and rejoined with single spaces, which would
 * otherwise erase whatever sat between them -- letting "1, Corinthians 13:4"
 * become a citation that the text does not contain and that normaliseCitation
 * rejects. The scanner must never accept what the authority refuses.
 *
 * Zero characters counts as "nothing but whitespace" too: TOKEN_RE splits a
 * glued abbreviation like "1Jn" into adjacent tokens "1" and "Jn" with no gap
 * at all, and that split must keep resolving -- only an actual non-whitespace
 * character (a comma, for instance) between tokens is disqualifying.
 */
function contiguous(text: string, toks: Token[]): boolean {
  for (let i = 1; i < toks.length; i++) {
    if (!/^\s*$/.test(text.slice(toks[i - 1].end, toks[i].start))) return false
  }
  return true
}

/**
 * Words that number a list item rather than a book.
 *
 * "chapter 2 John 1:1" numbers a chapter; the verse is John 1:1, not 2 John
 * 1:1. But the digit may still belong to the book -- "Point 1 Timothy 4:12"
 * is 1 Timothy, because there is no book called plain "Timothy". So this list
 * only breaks the tie when dropping the digit still names a real book.
 */
const ENUMERATORS = new Set([
  'chapter', 'verse', 'point', 'question', 'step', 'number', 'part',
  'section', 'item', 'lesson', 'day', 'week', 'note', 'rule', 'tip',
])

function isBareOrdinal(token: string): boolean {
  return /^[1-3](?:st|nd|rd)?$/i.test(token)
}

/**
 * The verses a reference names.
 *
 * "5:22-24" is three verses, "5:25, 33" is two. Capped, so a malformed or
 * hostile "119:1-176" cannot flood the allowlist.
 */
function expand(book: string, chapterRaw: string, firstRaw: string, tail: string): Citation[] {
  const chapter = Number(chapterRaw)
  const first = Number(firstRaw)
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > MAX_CHAPTER) return []
  if (!Number.isInteger(first) || first < 1 || first > MAX_VERSE) return []

  const verses = new Set<number>([first])
  let cursor = first
  for (const part of (tail ?? '').matchAll(/([-\u2013,])\s*(\d{1,3})(?!\s*:)/g)) {
    const n = Number(part[2])
    if (!Number.isInteger(n) || n < 1 || n > MAX_VERSE) continue
    if (part[1] === ',') {
      verses.add(n)
    } else {
      for (let v = cursor + 1; v <= n && verses.size < MAX_VERSES_PER_CITATION; v++) verses.add(v)
    }
    cursor = n
  }

  return Array.from(verses)
    .sort((a, b) => a - b)
    .slice(0, MAX_VERSES_PER_CITATION)
    .map((verse) => ({ book, chapter, verse }))
}

/**
 * Citation-shaped means a capitalised word of three or more letters sitting
 * immediately before a chapter:verse, where that word is not something that
 * is never a book and the numbers are within what scripture can hold. That is
 * narrow on purpose: it must catch "Genesys 1:1" without catching "the ratio
 * is 3:5", "at 5:25 pm", "Meet him Tuesday 7:30" or "Call the Hotline 1:800".
 */
function isCitationShaped(toks: Token[], chapterRaw: string, verseRaw: string): boolean {
  if (toks.length === 0) return false
  const last = toks[toks.length - 1]
  if (!/^[A-Z][A-Za-z.]{2,}$/.test(last.text)) return false
  if (NEVER_A_BOOK.has(last.text.toLowerCase())) return false
  const chapter = Number(chapterRaw)
  const verse = Number(verseRaw)
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > MAX_CHAPTER) return false
  if (!Number.isInteger(verse) || verse < 1 || verse > MAX_VERSE) return false
  return true
}

function scanOne(text: string, m: RegExpMatchArray, canon: CanonId): ScanHit | null {
  const anchorStart = m.index as number
  const anchorEnd = anchorStart + m[0].length

  const toks = tokensBefore(text, anchorStart)
  if (toks.length === 0) return null

  // The book phrase has to run right up to the number. Anything else between
  // them means this is not a citation.
  const last = toks[toks.length - 1]
  if (!/^\s*$/.test(text.slice(last.end, anchorStart))) return null

  const take = toks.slice(Math.max(0, toks.length - MAX_BOOK_TOKENS))

  // Longest phrase first, so "1 John" beats "John" and "the Gospel of John"
  // beats both. Iterate the full token list (not just `take`) so that when a
  // candidate's leading token is a bare ordinal, the token immediately before
  // the phrase is still reachable -- that is what tells "chapter 2 John"
  // apart from "Point 1 Timothy".
  const start = Math.max(0, toks.length - MAX_BOOK_TOKENS)
  for (let i = start; i < toks.length; i++) {
    const phraseTokens = toks.slice(i)
    if (!contiguous(text, phraseTokens)) continue
    const phrase = phraseTokens.map((t) => t.text).join(' ')
    const book = resolveBook(phrase.replace(PREFIX_RE, ''), canon)
    if (!book) continue

    // A leading ordinal after an enumerator word ("chapter 2 John") numbers a
    // list item, not the book -- unless dropping the ordinal leaves no real
    // book behind ("Point 1 Timothy"), in which case the digit was the book's
    // after all. Skip this candidate only when the shorter reading resolves,
    // so the loop falls through to it.
    if (phraseTokens.length > 1 && isBareOrdinal(phraseTokens[0].text)) {
      const before = i > 0 ? toks[i - 1] : undefined
      if (before && ENUMERATORS.has(before.text.toLowerCase())) {
        const shorterTokens = phraseTokens.slice(1)
        const shorterPhrase = shorterTokens.map((t) => t.text).join(' ')
        if (resolveBook(shorterPhrase.replace(PREFIX_RE, ''), canon)) continue
      }
    }

    const citations = expand(book, m[1], m[2], m[3])
    if (citations.length === 0) continue
    return {
      citations,
      start: phraseTokens[0].start,
      end: anchorEnd,
      raw: text.slice(phraseTokens[0].start, anchorEnd),
      resolved: true,
    }
  }

  if (isCitationShaped(take, m[1], m[2])) {
    return {
      citations: [],
      start: last.start,
      end: anchorEnd,
      raw: text.slice(last.start, anchorEnd),
      resolved: false,
    }
  }
  return null
}

/** Every citation in the text, resolved or merely citation-shaped. */
export function scanCitations(text: string, canon: CanonId = PLATFORM_CANON): ScanHit[] {
  if (!text) return []
  const hits: ScanHit[] = []
  for (const m of text.matchAll(ANCHOR_RE)) {
    const hit = scanOne(text, m as RegExpMatchArray, canon)
    if (hit) hits.push(hit)
  }
  return hits
}

/** The resolved citations only, deduplicated, in order of appearance. */
export function parseCitations(text: string, canon: CanonId = PLATFORM_CANON): Citation[] {
  const out: Citation[] = []
  const seen = new Set<string>()
  for (const hit of scanCitations(text, canon)) {
    for (const c of hit.citations) {
      const k = formatCitation(c)
      if (seen.has(k)) continue
      seen.add(k)
      out.push(c)
    }
  }
  return out
}

/**
 * One citation, on its own, anchored.
 *
 * The authority the scanner defers to. Anything this accepts, scanCitations
 * must find in prose -- a generated conformance test holds the two together.
 */
export function normaliseCitation(raw: string, canon: CanonId = PLATFORM_CANON): Citation | null {
  if (!raw) return null
  const m = /^\s*(.+?)\s+(\d{1,3}):(\d{1,3})\s*$/.exec(raw)
  if (!m) return null
  const book = resolveBook(m[1].replace(PREFIX_RE, ''), canon)
  if (!book) return null
  const chapter = Number(m[2])
  const verse = Number(m[3])
  if (!Number.isInteger(chapter) || chapter < 1) return null
  if (!Number.isInteger(verse) || verse < 1) return null
  return { book, chapter, verse }
}

