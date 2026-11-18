import { stitchPassages, wholeArgument, type StitchablePart } from '@/lib/sermons/stitching'
import { chunkTranscript } from '@/lib/sermons/chunking'

const normalise = (s: string) => s.replace(/\s+/g, ' ').trim()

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

/** A part as the chunker produces them, from a span of a known text. */
function partOf(text: string, ordinal: number, from: number, to: number): StitchablePart {
  return {
    ordinal,
    content: text.slice(from, to),
    charStart: from,
    charEnd: to,
    continuesPrev: from > 0,
    continuesNext: to < text.length,
  }
}

describe('stitchPassages', () => {
  const text = 'Love is patient. Love is kind. It keeps no record of wrongs.'

  it('returns a single part unchanged', () => {
    expect(stitchPassages([partOf(text, 0, 0, 16)])).toBe('Love is patient.')
  })

  it('joins two overlapping parts, keeping the overlap once', () => {
    const a = partOf(text, 0, 0, 30)
    const b = partOf(text, 1, 17, text.length)
    expect(stitchPassages([a, b])).toBe(text)
  })

  it('joins two adjacent parts with the space that separated them', () => {
    const a = partOf(text, 0, 0, 16)
    const b = partOf(text, 1, 17, text.length)
    expect(stitchPassages([a, b])).toBe(text)
  })

  it('does not care what order the parts arrive in', () => {
    const a = partOf(text, 0, 0, 30)
    const b = partOf(text, 1, 17, text.length)
    expect(stitchPassages([b, a])).toBe(stitchPassages([a, b]))
  })

  it('contributes nothing for a part wholly inside another', () => {
    const outer = partOf(text, 0, 0, text.length)
    const inner = partOf(text, 1, 17, 30)
    expect(stitchPassages([outer, inner])).toBe(text)
  })

  it('returns an empty string for no parts', () => {
    expect(stitchPassages([])).toBe('')
  })

  // The invariant the whole feature rests on: text that was cut can be made
  // whole again, with nothing lost and nothing said twice.
  it('REGRESSION: stitching every passage reproduces the transcript exactly', () => {
    for (const raw of [
      sermon(400),
      `First point.\n\n${sermon(200)}\n\nSecond point. ${sermon(200)}`,
      'word '.repeat(3000),
      `${'unbrokenword'.repeat(600)} Amen.`,
    ]) {
      const norm = normalise(raw)
      expect(stitchPassages(chunkTranscript(raw))).toBe(norm)
    }
  })
})

describe('wholeArgument', () => {
  it('returns just the passage when it is a complete point', () => {
    const parts: StitchablePart[] = [
      { ordinal: 0, content: 'A.', charStart: 0, charEnd: 2, continuesPrev: false, continuesNext: false },
      { ordinal: 1, content: 'B.', charStart: 3, charEnd: 5, continuesPrev: false, continuesNext: false },
    ]
    expect(wholeArgument(parts, 1).map((p) => p.ordinal)).toEqual([1])
  })

  it('walks back and forward across a cut argument', () => {
    const text = sermon(300)
    const parts = chunkTranscript(text)
    const middle = parts[Math.floor(parts.length / 2)]
    expect(middle.continuesPrev).toBe(true)

    const run = wholeArgument(parts, middle.ordinal, { maxChars: Number.MAX_SAFE_INTEGER })
    expect(run[0].continuesPrev).toBe(false)
    expect(run[run.length - 1].continuesNext).toBe(false)
    expect(run.map((p) => p.ordinal)).toContain(middle.ordinal)
  })

  it('stops at a paragraph edge rather than swallowing the next point', () => {
    const text = [`First. ${sermon(8)}`, `Second. ${sermon(8, 8)}`, `Third. ${sermon(8, 16)}`].join(
      '\n\n'
    )
    const parts = chunkTranscript(text, { targetChars: 700, overlapChars: 120 })
    const second = parts.find((p) => p.content.startsWith('Second.'))
    expect(second).toBeDefined()

    const run = wholeArgument(parts, second!.ordinal, { maxChars: Number.MAX_SAFE_INTEGER })
    const joined = stitchPassages(run)
    expect(joined.startsWith('Second.')).toBe(true)
    expect(joined).not.toContain('Third.')
  })

  it('honours a character budget, keeping the retrieved passage', () => {
    const text = sermon(300)
    const parts = chunkTranscript(text)
    const middle = parts[Math.floor(parts.length / 2)]

    const run = wholeArgument(parts, middle.ordinal, { maxChars: 1 })
    expect(run.map((p) => p.ordinal)).toEqual([middle.ordinal])
  })

  it('returns nothing for an ordinal it does not hold', () => {
    expect(wholeArgument([], 3)).toEqual([])
  })
})
