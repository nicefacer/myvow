/**
 * Splits a transcript into overlapping passages for embedding.
 *
 * Three things decide where a cut lands, in this order of preference:
 *
 * 1. A paragraph break. A blank line in a transcript is the strongest
 *    structural signal there is -- a new point, a new heading, a change of
 *    subject -- so a sermon's "second responsibility" becomes its own passage
 *    rather than the tail of the first one.
 * 2. A sentence boundary. A passage cut mid-sentence embeds half an argument:
 *    "Turn with me to Ephesians 5:25." can end one passage and the verse it
 *    introduces begin the next, and neither vector then means much. Known
 *    abbreviations ("Dr.", "vv.") are not sentence ends.
 * 3. A word boundary. Only when the text offers no punctuation at all. Half a
 *    word carries no meaning into an embedding.
 *
 * Overlap is the point of the overlap. Without it, a question whose answer
 * straddles a boundary matches neither side well, and retrieval silently
 * misses the best passage in the sermon -- a failure nothing in the system
 * would surface. It costs a little storage and removes the whole class.
 *
 * A cut at a paragraph break carries NO overlap: overlap exists to protect a
 * sentence split across a boundary, and a sentence does not straddle a blank
 * line. That keeps each point of a sermon a clean passage.
 *
 * TWO CONSTRAINTS BOUND THE SIZES, and both are silent when violated:
 *
 * The embedding model reads 512 tokens (BAAI/bge-small-en-v1.5) and ai.ts
 * sends `truncate: true`, so a passage past that ceiling keeps its tail in the
 * database and loses it from the vector. CHUNK_MAX_CHARS is the ceiling in
 * characters at a conservative 3.6 chars per token. Raising it means changing
 * the embedding model first.
 *
 * Every passage must remain an exact substring of the whitespace-normalised
 * transcript, because the scripture scan locates it there to map findings
 * across passage boundaries (planChunkFindings in scripture/sermon-scan.ts).
 * So the paragraph structure of the ORIGINAL text decides where to cut, while
 * the text that is emitted is always the normalised form. A passage cut any
 * other way cannot be located, and the scan degrades to judging each passage
 * alone -- missing a citation in one passage whose recitation continues in the
 * next.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this
 * repository, so character sets here are built from code points.
 */
import { EMBEDDING_MAX_CHARS } from './embedding-config'

export interface Chunk {
  ordinal: number
  content: string
  /**
   * Where this passage sits in the whitespace-normalised transcript.
   *
   * Two things depend on it. Stitching (sermons/stitching.ts) rejoins
   * continuation parts by arithmetic on these offsets rather than by matching
   * strings, so a passage retrieved mid-argument can be made whole again. And
   * the scripture scan's own search for each passage becomes a check rather
   * than a hunt.
   */
  charStart: number
  charEnd: number
  /** This passage begins inside an argument that started before it. */
  continuesPrev: boolean
  /** This passage's argument runs on into the passage after it. */
  continuesNext: boolean
}

/** Roughly 700 tokens, inside the recommended 500-800 band. */
export const CHUNK_TARGET_CHARS = 2800

/**
 * The ceiling, roughly 900 tokens.
 *
 * A passage may run past the target up to this when the sentence it is in has
 * not finished. This is a RETRIEVAL ceiling, not the model's: bge-m3 reads
 * 8192 tokens, so the limit here is about keeping a vector specific enough to
 * match a question rather than about what the server will accept. A passage
 * that averages too much text matches everything weakly and nothing well.
 *
 * It is clamped to EMBEDDING_MAX_CHARS regardless, so the chunker can never
 * hand the embedder something it must refuse.
 */
export const CHUNK_MAX_CHARS = 3600

/** Roughly 130 tokens, inside the recommended 80-120 band at 3 chars/token. */
export const CHUNK_OVERLAP_CHARS = 400

export interface ChunkOptions {
  targetChars?: number
  overlapChars?: number
  /** Defaults to 1.2x the target, or CHUNK_MAX_CHARS when the target is. */
  maxChars?: number
}

/** The characters JavaScript's \s matches, as code points. */
const WHITESPACE = new Set<number>([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005,
  0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
])

/** Line terminators, for telling a paragraph break from a wrapped line. */
const LINE_BREAKS = new Set<number>([0x0a, 0x0b, 0x0c, 0x0d, 0x2028, 0x2029])

/** Ends a sentence. */
const ENDERS = new Set<string>(['.', '!', '?'])

/** May sit between the punctuation and the space: quotes and brackets. */
const CLOSERS = new Set<string>([
  '"',
  "'",
  ')',
  ']',
  '}',
  String.fromCharCode(0x2019), // right single quote
  String.fromCharCode(0x201d), // right double quote
  String.fromCharCode(0xbb), // right guillemet
])

/**
 * Words whose trailing period does not end a sentence.
 *
 * Titles and the reference abbreviations a preacher actually says aloud and a
 * transcriber actually writes. A single letter is treated as an initial, which
 * also covers "e.g." and "i.e." by their final letter.
 */
const ABBREVIATIONS = new Set<string>([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'rev',
  'fr',
  'st',
  'sr',
  'jr',
  'vs',
  'vv',
  'cf',
  'ch',
  'chap',
  'etc',
  'al',
  'no',
  'pp',
  'ff',
  'esp',
  'approx',
  'dept',
  'inc',
  'ltd',
  'co',
  'kjv',
  'niv',
  'esv',
  'nkjv',
  'nasb',
  'lxx',
])

interface Structure {
  /** text.replace(/\s+/g, ' ').trim(), exactly. */
  normalised: string
  /** Offsets in `normalised` where a paragraph of the original begins. */
  paragraphStarts: number[]
}

/**
 * Collapses whitespace, remembering where the original's paragraphs began.
 *
 * The collapse must match `text.replace(/\s+/g, ' ').trim()` character for
 * character, because the scripture scan normalises the transcript that way and
 * then looks for each passage inside it.
 */
function readStructure(text: string): Structure {
  const out: string[] = []
  const paragraphStarts: number[] = []
  let length = 0
  let i = 0

  while (i < text.length) {
    const code = text.charCodeAt(i)
    if (!WHITESPACE.has(code)) {
      out.push(text[i])
      length += 1
      i += 1
      continue
    }

    // Walk the whole run of whitespace, counting line terminators. CR LF is
    // one break, or every ordinary line end would look like a paragraph.
    let breaks = 0
    let j = i
    while (j < text.length && WHITESPACE.has(text.charCodeAt(j))) {
      const c = text.charCodeAt(j)
      if (c === 0x0d && j + 1 < text.length && text.charCodeAt(j + 1) === 0x0a) {
        breaks += 1
        j += 2
        continue
      }
      if (LINE_BREAKS.has(c)) breaks += 1
      j += 1
    }

    // A leading run emits nothing, which is the trim. A trailing run is
    // dropped below for the same reason.
    if (length > 0) {
      out.push(' ')
      length += 1
      if (breaks >= 2) paragraphStarts.push(length)
    }
    i = j
  }

  // Drop the trailing space a final whitespace run left behind.
  if (length > 0 && out[out.length - 1] === ' ') {
    out.pop()
    length -= 1
  }

  // A paragraph start at the very end points past the last character.
  while (paragraphStarts.length > 0 && paragraphStarts[paragraphStarts.length - 1] >= length) {
    paragraphStarts.pop()
  }

  return { normalised: out.join(''), paragraphStarts }
}

/** True when the word ending at `dot` is an abbreviation, not a sentence. */
function isAbbreviation(s: string, dot: number): boolean {
  let from = dot
  while (from > 0) {
    const c = s[from - 1]
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
      from -= 1
      continue
    }
    break
  }
  const word = s.slice(from, dot)
  if (word.length === 0) return false
  // A single letter is an initial: "C. S. Lewis", and the "g" of "e.g.".
  if (word.length === 1 && /[A-Za-z]/.test(word)) return true
  return ABBREVIATIONS.has(word.toLowerCase())
}

/** Offsets in `s` where a sentence begins, ascending. 0 is not included. */
function readSentenceStarts(s: string): number[] {
  const out: number[] = []
  for (let i = 0; i < s.length; i += 1) {
    if (!ENDERS.has(s[i])) continue
    let j = i + 1
    while (j < s.length && CLOSERS.has(s[j])) j += 1
    // Only a space proves the sentence ended: "3.5" and "5:25a" do not.
    if (j >= s.length || s[j] !== ' ') continue
    if (s[i] === '.' && isAbbreviation(s, i)) continue
    out.push(j + 1)
  }
  return out
}

/** The largest value in ascending `xs` that is <= x, or -1. */
function floorOf(xs: number[], x: number): number {
  let lo = 0
  let hi = xs.length - 1
  let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (xs[mid] <= x) {
      best = xs[mid]
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return best
}

/** The smallest value in ascending `xs` that is >= x, or -1. */
function ceilOf(xs: number[], x: number): number {
  let lo = 0
  let hi = xs.length - 1
  let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (xs[mid] >= x) {
      best = xs[mid]
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }
  return best
}

export function chunkTranscript(text: string, opts: ChunkOptions = {}): Chunk[] {
  const asked = opts.targetChars ?? CHUNK_TARGET_CHARS
  const overlap = opts.overlapChars ?? CHUNK_OVERLAP_CHARS
  // Never above what the embedder will take in one piece: a passage the
  // server has to refuse, or worse clip, is the failure this bounds. The
  // TARGET is clamped as well as the ceiling -- clamping only the ceiling
  // leaves the cut aiming past it, and a boundary found out there is accepted
  // on its own merits.
  const max = Math.min(
    EMBEDDING_MAX_CHARS,
    Math.max(
      asked,
      opts.maxChars ?? (opts.targetChars === undefined ? CHUNK_MAX_CHARS : Math.round(asked * 1.2))
    )
  )
  const target = Math.min(asked, max)

  const { normalised, paragraphStarts } = readStructure(text)
  if (!normalised) return []
  if (normalised.length <= max) {
    return [
      {
        ordinal: 0,
        content: normalised,
        charStart: 0,
        charEnd: normalised.length,
        continuesPrev: false,
        continuesNext: false,
      },
    ]
  }

  const sentenceStarts = readSentenceStarts(normalised)
  const pools = [paragraphStarts, sentenceStarts]
  const paragraphSet = new Set(paragraphStarts)
  const length = normalised.length

  // Refuse a passage so short it is mostly overlap, even to reach a boundary.
  const minimum = Math.ceil(target / 2)

  const chunks: Chunk[] = []
  let start = 0
  let ordinal = 0

  while (start < length) {
    const end = chooseEnd(start)

    // Offsets are of the trimmed content, so they locate exactly what is
    // stored. A cut always lands on a non-space character, so in practice
    // nothing is trimmed from the front; the arithmetic is here so that a
    // word-boundary fallback landing on a space cannot shift the span.
    const raw = normalised.slice(start, end)
    const lead = raw.length - raw.trimStart().length
    const content = raw.trim()

    if (content) {
      const charStart = start + lead
      chunks.push({
        ordinal,
        content,
        charStart,
        charEnd: charStart + content.length,
        // A paragraph break is a clean edge: the preacher finished a thought.
        // Anything else means this passage holds a fragment of an argument
        // that the neighbouring passage also holds part of.
        continuesPrev: start !== 0 && !paragraphSet.has(start),
        continuesNext: end < length && !paragraphSet.has(end),
      })
      ordinal += 1
    }
    if (end >= length) break
    start = nextStart(start, end)
  }

  return chunks

  function chooseEnd(from: number): number {
    if (length - from <= max) return length
    const soft = from + target
    const hard = from + max

    // A boundary inside the target size. The last one fills the passage.
    for (const pool of pools) {
      const b = floorOf(pool, soft)
      if (b >= from + minimum) return b
    }
    // None: spend the slack up to the ceiling rather than cut a sentence.
    for (const pool of pools) {
      const b = ceilOf(pool, soft + 1)
      if (b !== -1 && b <= hard) return b
    }
    // Unpunctuated text. A word boundary, then the ceiling for a word that is
    // somehow longer than the whole window.
    const atSoft = normalised.lastIndexOf(' ', soft)
    if (atSoft > from) return atSoft
    const atHard = normalised.lastIndexOf(' ', hard)
    if (atHard > from) return atHard
    return hard
  }

  function nextStart(from: number, end: number): number {
    // A paragraph break needs no overlap: a sentence does not straddle one,
    // and starting here gives the next point a passage of its own.
    if (paragraphSet.has(end)) return end

    const rewound = Math.max(end - overlap, from + 1)
    // At or before the rewind point, so the overlap is at least as asked.
    for (const pool of pools) {
      const b = floorOf(pool, rewound)
      if (b > from && b < end) return b
    }
    // Otherwise the nearest boundary after it: a little less overlap beats
    // beginning the passage halfway through a sentence.
    for (const pool of pools) {
      const b = ceilOf(pool, rewound)
      if (b !== -1 && b > from && b < end) return b
    }
    const space = normalised.indexOf(' ', rewound)
    return space === -1 || space >= end ? rewound : space + 1
  }
}
