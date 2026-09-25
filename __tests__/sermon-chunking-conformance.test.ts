/**
 * The app's chunker and the Azure Function's Python port cut passages the
 * same way.
 *
 * The scripture scan locates each stored passage inside the transcript to map
 * findings across passage boundaries (planChunkFindings). Passages cut
 * differently cannot be located, and the scan silently degrades to judging
 * each passage alone. The same fixture is asserted by
 * azure_functions/tests/test_chunker.py.
 */
import fs from 'fs'
import path from 'path'
import { chunkTranscript } from '@/lib/sermons/chunking'

interface Case {
  name: string
  text: string
  opts: { targetChars?: number; overlapChars?: number }
  expected: Array<{ ordinal: number; content: string }>
}

const fixture: { cases: Case[] } = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'sermon-chunking-cases.json'), 'utf8')
)

describe('chunking conformance fixture', () => {
  it('covers the cases that differ between languages', () => {
    const texts = fixture.cases.map((c) => c.text).join('')
    // U+00A0, U+FEFF are whitespace to JavaScript; U+0085, U+001C are not.
    for (const code of [0xa0, 0xfeff, 0x85, 0x1c]) {
      expect(texts.includes(String.fromCharCode(code))).toBe(true)
    }
    expect(fixture.cases.length).toBeGreaterThanOrEqual(8)
  })

  for (const c of fixture.cases) {
    it(`matches: ${c.name}`, () => {
      expect(chunkTranscript(c.text, c.opts)).toEqual(c.expected)
    })
  }
})
