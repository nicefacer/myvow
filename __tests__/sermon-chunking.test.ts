import {
  chunkTranscript,
  CHUNK_TARGET_CHARS,
  CHUNK_OVERLAP_CHARS,
} from '@/lib/sermons/chunking'

describe('chunkTranscript', () => {
  it('returns nothing for empty or whitespace input', () => {
    expect(chunkTranscript('')).toEqual([])
    expect(chunkTranscript('   \n  ')).toEqual([])
  })

  it('keeps a short transcript as a single chunk', () => {
    const chunks = chunkTranscript('Grace and peace to you.')
    expect(chunks).toEqual([{ ordinal: 0, content: 'Grace and peace to you.' }])
  })

  it('numbers chunks from zero, contiguously', () => {
    const chunks = chunkTranscript('word '.repeat(2000))
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i))
  })

  it('keeps chunks near the target size', () => {
    for (const c of chunkTranscript('word '.repeat(2000))) {
      expect(c.content.length).toBeLessThanOrEqual(CHUNK_TARGET_CHARS * 1.5)
    }
  })

  // The reason overlap exists. A question whose answer straddles a boundary
  // must still match something, or retrieval silently misses the best passage
  // in the sermon.
  it('REGRESSION: overlaps so a sentence spanning a boundary is still findable', () => {
    const marker = 'THE MARRIAGE COVENANT IS RESTORED BY GRACE'
    const filler = 'x'.repeat(CHUNK_TARGET_CHARS - 20)
    const chunks = chunkTranscript(`${filler} ${marker} ${filler}`)

    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.some((c) => c.content.includes(marker))).toBe(true)
  })

  it('is deterministic', () => {
    const text = 'word '.repeat(1500)
    expect(chunkTranscript(text)).toEqual(chunkTranscript(text))
  })

  it('trims every chunk, so no chunk is padded with boundary whitespace', () => {
    for (const c of chunkTranscript('alpha bravo charlie delta '.repeat(200))) {
      expect(c.content).toBe(c.content.trim())
      expect(c.content.length).toBeGreaterThan(0)
    }
  })

  // Every part of the transcript has to land in some chunk. A gap is content
  // that can never be retrieved, and nothing would otherwise reveal it.
  it('REGRESSION: covers the whole transcript with no gap', () => {
    const words = Array.from({ length: 900 }, (_, i) => `w${i}`)
    const chunks = chunkTranscript(words.join(' '))
    const joined = chunks.map((c) => c.content).join(' ')
    for (const w of words) {
      expect(joined.split(/\s+/)).toContain(w)
    }
  })

  it('honours explicit tuning', () => {
    const chunks = chunkTranscript('word '.repeat(500), { targetChars: 200, overlapChars: 20 })
    expect(chunks.length).toBeGreaterThan(5)
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(300)
  })

  it('exposes its tuning constants', () => {
    expect(CHUNK_OVERLAP_CHARS).toBeGreaterThan(0)
    expect(CHUNK_OVERLAP_CHARS).toBeLessThan(CHUNK_TARGET_CHARS)
  })
})
