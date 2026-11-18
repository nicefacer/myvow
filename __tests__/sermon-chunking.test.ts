import {
  chunkTranscript,
  CHUNK_TARGET_CHARS,
  CHUNK_OVERLAP_CHARS,
  CHUNK_MAX_CHARS,
} from '@/lib/sermons/chunking'
import { EMBEDDING_DIMENSIONS, EMBEDDING_MAX_CHARS } from '@/lib/sermons/embedding-config'

/** The whitespace normalisation the scripture scan also performs. */
const normalise = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Well-punctuated sermon prose, n sentences long. */
function sermon(n: number, offset = 0): string {
  const bodies = [
    'The husband is called to love his wife as Christ loved the church and gave himself up for her',
    'Ephesians five twenty five does not describe a feeling but a surrender of self',
    'Peter tells husbands to live with their wives in an understanding way',
    'Consider what that sacrifice cost and what it asks of you this week at home',
  ]
  return Array.from(
    { length: n },
    (_, i) => `${bodies[(i + offset) % bodies.length]} ${i + offset}.`
  ).join(' ')
}

/** Where each chunk sits in the normalised transcript, in order. */
function locate(text: string, chunks: Array<{ content: string }>) {
  const norm = normalise(text)
  const spans: Array<{ start: number; end: number }> = []
  let from = 0
  for (const c of chunks) {
    const at = norm.indexOf(c.content, from)
    expect(at).toBeGreaterThanOrEqual(0)
    spans.push({ start: at, end: at + c.content.length })
    from = at + 1
  }
  return spans
}

describe('chunkTranscript', () => {
  it('returns nothing for empty or whitespace input', () => {
    expect(chunkTranscript('')).toEqual([])
    expect(chunkTranscript('   \n  ')).toEqual([])
  })

  it('keeps a short transcript as a single chunk', () => {
    const chunks = chunkTranscript('Grace and peace to you.')
    expect(chunks).toHaveLength(1)
    expect(chunks[0].content).toBe('Grace and peace to you.')
  })

  it('numbers chunks from zero, contiguously', () => {
    const chunks = chunkTranscript(sermon(400))
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i))
  })

  it('is deterministic', () => {
    const text = sermon(300)
    expect(chunkTranscript(text)).toEqual(chunkTranscript(text))
  })

  it('trims every chunk, so no chunk is padded with boundary whitespace', () => {
    for (const c of chunkTranscript(sermon(300))) {
      expect(c.content).toBe(c.content.trim())
      expect(c.content.length).toBeGreaterThan(0)
    }
  })

  // ---- the point of the rewrite -------------------------------------------

  // A chunk cut mid-sentence embeds half an argument. The preacher's claim and
  // the verse he grounds it in must not land in different vectors.
  it('ends every chunk at a sentence boundary when the transcript is punctuated', () => {
    const chunks = chunkTranscript(sermon(400))
    expect(chunks.length).toBeGreaterThan(3)
    for (const c of chunks) {
      expect(c.content).toMatch(/[.!?][")\]]?$/)
    }
  })

  it('begins every chunk at a sentence boundary when the transcript is punctuated', () => {
    const chunks = chunkTranscript(sermon(400))
    for (const c of chunks) {
      expect(c.content).toMatch(/^[A-Z0-9("]/)
    }
  })

  // A blank line in a transcript is the strongest structural signal there is:
  // a new point, a new heading, a change of subject. Cut there by preference.
  it('prefers a paragraph break to a sentence boundary', () => {
    const point = (label: string) => `${label} ${sermon(6)}`
    const text = [point('First.'), point('Second.'), point('Third.')].join('\n\n')
    const chunks = chunkTranscript(text, { targetChars: 700, overlapChars: 120 })

    expect(chunks.length).toBeGreaterThan(1)
    // Some chunk starts exactly where a new point starts.
    expect(chunks.some((c) => c.content.startsWith('Second.'))).toBe(true)
  })

  it('does not mistake an abbreviation for the end of a sentence', () => {
    const text = `${sermon(40)} Dr. Lloyd Jones and Mr. Spurgeon both read vv. 25 to 33 this way. ${sermon(40)}`
    for (const c of chunkTranscript(text, { targetChars: 300, overlapChars: 80 })) {
      expect(c.content).not.toMatch(/\b(Dr|Mr|Mrs|vv|cf)\.$/)
    }
  })

  // ---- hard limits --------------------------------------------------------

  // The embedding server truncates silently (ai.ts sends truncate: true), so a
  // chunk over the model's window loses its tail from the vector while keeping
  // it in the database. Nothing would surface that.
  it('REGRESSION: never emits a chunk past the ceiling the embedding model can read', () => {
    for (const c of chunkTranscript(sermon(600))) {
      expect(c.content.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS)
    }
  })

  it('keeps the ceiling inside what the embedder will accept in one piece', () => {
    // bge-m3: 1024 dimensions, an 8192-token window. The ceiling here is a
    // retrieval choice well inside that, and the clamp is what guarantees the
    // chunker can never hand the embedder something it must refuse.
    expect(EMBEDDING_DIMENSIONS).toBe(1024)
    expect(CHUNK_MAX_CHARS).toBeLessThanOrEqual(EMBEDDING_MAX_CHARS)
  })

  it('REGRESSION: clamps a caller-supplied ceiling to the embedding budget', () => {
    const huge = EMBEDDING_MAX_CHARS * 3
    const text = sermon(4000)
    expect(text.length).toBeGreaterThan(EMBEDDING_MAX_CHARS)
    for (const c of chunkTranscript(text, { targetChars: huge, maxChars: huge })) {
      expect(c.content.length).toBeLessThanOrEqual(EMBEDDING_MAX_CHARS)
    }
  })

  // ---- spans and continuation, which stitching reads ----------------------

  it('records a span that locates the passage exactly in the transcript', () => {
    const text = sermon(300)
    const norm = normalise(text)
    for (const c of chunkTranscript(text)) {
      expect(norm.slice(c.charStart, c.charEnd)).toBe(c.content)
    }
  })

  it('marks a passage cut mid-argument as continuing both ways', () => {
    const chunks = chunkTranscript(sermon(300))
    const middle = chunks[Math.floor(chunks.length / 2)]
    expect(middle.continuesPrev).toBe(true)
    expect(middle.continuesNext).toBe(true)
    expect(chunks[0].continuesPrev).toBe(false)
    expect(chunks[chunks.length - 1].continuesNext).toBe(false)
  })

  it('marks a passage that is a complete point as continuing neither way', () => {
    const text = [`First. ${sermon(6)}`, `Second. ${sermon(6, 6)}`].join('\n\n')
    const chunks = chunkTranscript(text, { targetChars: 700, overlapChars: 120 })
    const second = chunks.find((c) => c.content.startsWith('Second.'))
    expect(second).toBeDefined()
    expect(second!.continuesPrev).toBe(false)
  })

  it('treats a single-chunk transcript as a complete point', () => {
    const [only] = chunkTranscript('Grace and peace to you.')
    expect(only).toEqual({
      ordinal: 0,
      content: 'Grace and peace to you.',
      charStart: 0,
      charEnd: 23,
      continuesPrev: false,
      continuesNext: false,
    })
  })

  it('cuts a paragraph that is longer than the ceiling rather than overrunning', () => {
    const chunks = chunkTranscript(`${'unbrokenword'.repeat(400)} Amen.`)
    expect(chunks.length).toBeGreaterThan(1)
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS)
  })

  it('falls back to word boundaries when the transcript has no punctuation at all', () => {
    const chunks = chunkTranscript('word '.repeat(2000))
    expect(chunks.length).toBeGreaterThan(1)
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS)
      expect(c.content.startsWith('ord')).toBe(false)
    }
  })

  // ---- overlap ------------------------------------------------------------

  // The reason overlap exists. A question whose answer straddles a boundary
  // must still match something, or retrieval silently misses the best passage.
  it('REGRESSION: overlaps so a sentence spanning a boundary is still findable', () => {
    const marker = 'The marriage covenant is restored by grace alone.'
    const chunks = chunkTranscript(`${sermon(200)} ${marker} ${sermon(200)}`)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.some((c) => c.content.includes(marker))).toBe(true)
  })

  it('overlaps consecutive chunks by at least the configured amount', () => {
    const text = sermon(600)
    const chunks = chunkTranscript(text)
    const spans = locate(text, chunks)
    for (let i = 0; i + 1 < spans.length; i += 1) {
      expect(spans[i].end - spans[i + 1].start).toBeGreaterThanOrEqual(CHUNK_OVERLAP_CHARS)
    }
  })

  // ---- invariants the rest of the subsystem depends on --------------------

  // planChunkFindings locates each stored passage inside the normalised
  // transcript to map scripture findings across passage boundaries. A passage
  // that is not an exact substring cannot be located, and the scan silently
  // degrades to judging each passage alone.
  it('REGRESSION: every chunk is an exact substring of the normalised transcript', () => {
    const text = `First point.\n\n${sermon(300)}\r\n\r\nSecond point. ${sermon(300)}`
    const norm = normalise(text)
    for (const c of chunkTranscript(text)) {
      expect(norm).toContain(c.content)
    }
  })

  it('REGRESSION: chunks are locatable in increasing order, as the scan walks them', () => {
    const text = sermon(500)
    const spans = locate(text, chunkTranscript(text))
    for (let i = 0; i + 1 < spans.length; i += 1) {
      expect(spans[i + 1].start).toBeGreaterThan(spans[i].start)
    }
  })

  // Every part of the transcript has to land in some chunk. A gap is content
  // that can never be retrieved, and nothing would otherwise reveal it.
  it('REGRESSION: covers the whole transcript with no gap', () => {
    const text = sermon(500)
    const spans = locate(text, chunkTranscript(text))
    expect(spans[0].start).toBe(0)
    expect(spans[spans.length - 1].end).toBe(normalise(text).length)
    for (let i = 0; i + 1 < spans.length; i += 1) {
      expect(spans[i + 1].start).toBeLessThanOrEqual(spans[i].end)
    }
  })

  // ---- tuning -------------------------------------------------------------

  it('honours explicit tuning', () => {
    const chunks = chunkTranscript(sermon(200), { targetChars: 300, overlapChars: 60 })
    expect(chunks.length).toBeGreaterThan(5)
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(360)
  })

  it('lands its default size in the band the embedding model allows', () => {
    const lengths = chunkTranscript(sermon(800)).map((c) => c.content.length)
    const median = lengths.sort((a, b) => a - b)[Math.floor(lengths.length / 2)]
    // Roughly 300-450 tokens at 4 chars per token.
    expect(median).toBeGreaterThanOrEqual(1200)
    expect(median).toBeLessThanOrEqual(CHUNK_MAX_CHARS)
  })

  it('exposes its tuning constants', () => {
    expect(CHUNK_OVERLAP_CHARS).toBeGreaterThan(0)
    expect(CHUNK_OVERLAP_CHARS).toBeLessThan(CHUNK_TARGET_CHARS)
    expect(CHUNK_TARGET_CHARS).toBeLessThanOrEqual(CHUNK_MAX_CHARS)
    // The recommended overlap band is 80-120 tokens.
    expect(CHUNK_OVERLAP_CHARS / 4).toBeGreaterThanOrEqual(80)
    expect(CHUNK_OVERLAP_CHARS / 4).toBeLessThanOrEqual(120)
  })
})
