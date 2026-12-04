/**
 * Chunking a document that has headings and pages.
 *
 * chunkTranscript is deliberately not touched by any of this. It has a Python
 * port in azure_functions and the two are held to one shared case table, so
 * changing it means changing both or letting them drift. chunkDocument wraps
 * it: the port stays correct without being touched, and
 * __tests__/sermon-chunking.test.ts still passes unchanged.
 *
 * The rule under test is that a chunk never straddles two headings. A passage
 * beginning under "Forgiveness" and ending under "Church discipline" belongs
 * to neither, and whichever heading it were labelled with would be half wrong
 * at the point a member is told what they are reading.
 */
import { chunkDocument, chunkTranscript } from '@/lib/sermons/chunking'

const para = (word: string, times: number) => `${word} `.repeat(times).trim()

describe('chunkDocument', () => {
  it('keeps each chunk under its own heading', () => {
    const text = ['Forgiveness', para('grace', 40), 'Church discipline', para('order', 40)].join('\n')
    const headings = [
      { text: 'Forgiveness', offset: 0, level: 1 },
      { text: 'Church discipline', offset: text.indexOf('Church discipline'), level: 1 },
    ]

    const chunks = chunkDocument({ text, headings, targetChars: 80, overlapChars: 10 })

    expect(chunks.length).toBeGreaterThan(2)
    for (const c of chunks) {
      // The giveaway: a chunk labelled with one heading must not contain the
      // other section's word.
      if (c.heading === 'Forgiveness') expect(c.content).not.toContain('order')
      if (c.heading === 'Church discipline') expect(c.content).not.toContain('grace')
    }
    expect(new Set(chunks.map((c) => c.heading))).toEqual(
      new Set(['Forgiveness', 'Church discipline'])
    )
  })

  it('numbers chunks across the document, not within a section', () => {
    const text = ['One', para('a', 30), 'Two', para('b', 30)].join('\n')
    const headings = [
      { text: 'One', offset: 0, level: 1 },
      { text: 'Two', offset: text.indexOf('\nTwo') + 1, level: 1 },
    ]
    const chunks = chunkDocument({ text, headings, targetChars: 60, overlapChars: 10 })

    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i))
  })

  it('records the enclosing headings outermost first', () => {
    const text = ['Marriage', 'Forgiveness', para('grace', 20)].join('\n')
    const headings = [
      { text: 'Marriage', offset: 0, level: 1 },
      { text: 'Forgiveness', offset: text.indexOf('Forgiveness'), level: 2 },
    ]
    const chunks = chunkDocument({ text, headings, targetChars: 400 })

    const deepest = chunks[chunks.length - 1]
    expect(deepest.heading).toBe('Forgiveness')
    expect(deepest.headingPath).toEqual(['Marriage', 'Forgiveness'])
  })

  it('pops back out when a later heading is higher up', () => {
    const text = ['Marriage', 'Forgiveness', para('x', 10), 'Eldership', para('y', 10)].join('\n')
    const headings = [
      { text: 'Marriage', offset: 0, level: 1 },
      { text: 'Forgiveness', offset: text.indexOf('Forgiveness'), level: 2 },
      { text: 'Eldership', offset: text.indexOf('Eldership'), level: 1 },
    ]
    const chunks = chunkDocument({ text, headings, targetChars: 400 })

    const last = chunks[chunks.length - 1]
    expect(last.headingPath).toEqual(['Eldership'])
  })

  // A document's preamble is not under its first section, and saying it was
  // would attribute a title page to a chapter.
  it('gives text above the first heading no heading at all', () => {
    const text = ['A preface nobody titled.', 'Chapter One', para('z', 10)].join('\n')
    const headings = [{ text: 'Chapter One', offset: text.indexOf('Chapter One'), level: 1 }]
    const chunks = chunkDocument({ text, headings, targetChars: 400 })

    expect(chunks[0].heading).toBeNull()
    expect(chunks[0].headingPath).toEqual([])
    expect(chunks[0].content).toContain('preface')
  })

  it('records the page a passage starts on', () => {
    const text = [para('a', 20), para('b', 20)].join('\n')
    const pages = [
      { page: 1, offset: 0 },
      { page: 2, offset: text.indexOf('b') },
    ]
    const chunks = chunkDocument({ text, pages, targetChars: 60, overlapChars: 5 })

    expect(chunks[0].pageNumber).toBe(1)
    expect(new Set(chunks.map((c) => c.pageNumber))).toEqual(new Set([1]))
  })

  it('reports no page for a document that has none', () => {
    const chunks = chunkDocument({ text: para('a', 10) })
    expect(chunks[0].pageNumber).toBeNull()
  })

  it('behaves like the plain chunker when there are no headings', () => {
    const text = para('word', 200)
    const plain = chunkTranscript(text, { targetChars: 300, overlapChars: 40 })
    const document = chunkDocument({ text, targetChars: 300, overlapChars: 40 })

    expect(document.map((c) => c.content)).toEqual(plain.map((c) => c.content))
    expect(document.every((c) => c.heading === null)).toBe(true)
  })

  it('ignores a blank heading rather than splitting on it', () => {
    const text = `Real heading\n${para('a', 20)}`
    const chunks = chunkDocument({
      text,
      headings: [
        { text: '   ', offset: 0, level: 1 },
        { text: 'Real heading', offset: 0, level: 1 },
      ],
      targetChars: 400,
    })
    expect(chunks.every((c) => c.heading === 'Real heading')).toBe(true)
  })

  it('returns nothing for an empty document', () => {
    expect(chunkDocument({ text: '   ' })).toEqual([])
  })
})
