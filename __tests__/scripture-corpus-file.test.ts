import { createHash } from 'crypto'
import { gunzipSync } from 'zlib'
import { readFileSync } from 'fs'
import path from 'path'
import { codesForCanon, resolveBookCode } from '@/lib/scripture/books'
import { parseVplLine, isOmittedVerse, readCorpus } from '../scripts/seed-scripture'

const GZ = path.join(process.cwd(), 'prisma/data/scripture/web-protestant.txt.gz')
const EXPECTED_SHA256 = 'b84d223aa6fd5dd242d7ec4b625f67351809743904d70b978b14c8a8b73a9465'

describe('committed corpus', () => {
  // Pins the exact bytes the guardrail verifies against. If this fails, the
  // corpus changed and SOURCE.md is now lying about what is in the tree.
  it('matches its recorded checksum', () => {
    const sha = createHash('sha256').update(readFileSync(GZ)).digest('hex')
    expect(sha).toBe(EXPECTED_SHA256)
  })

  const lines = gunzipSync(readFileSync(GZ)).toString('utf8').split('\n').filter(Boolean)

  it('holds the whole Protestant canon', () => {
    expect(lines).toHaveLength(31103)
  })

  // The eBible-vs-USFM divergence, pinned. If books.ts ever loses a code, a
  // dozen books seed empty and every citation to them fails verification.
  it('resolves every book code present in the corpus', () => {
    const codes = new Set(lines.map((l) => l.split(' ')[0]))
    expect(codes.size).toBe(66)
    for (const code of codes) {
      expect(resolveBookCode(code, 'PROTESTANT')).not.toBeNull()
    }
  })

  it('uses exactly the codes the registry declares', () => {
    const codes = new Set(lines.map((l) => l.split(' ')[0]))
    expect([...codes].sort()).toEqual([...codesForCanon('PROTESTANT')].sort())
  })
})

describe('parseVplLine', () => {
  it('parses a verse line', () => {
    expect(
      parseVplLine('EPH 5:25 Husbands, love your wives, even as Christ also loved the assembly')
    ).toEqual({
      book: 'Ephesians',
      chapter: 5,
      verse: 25,
      text: 'Husbands, love your wives, even as Christ also loved the assembly',
    })
  })

  it('keeps colons inside the verse text', () => {
    const parsed = parseVplLine('PSA 46:10 He says: be still.')
    expect(parsed?.text).toBe('He says: be still.')
    expect(parsed?.verse).toBe(10)
  })

  it('rejects a blank line', () => {
    expect(parseVplLine('')).toBeNull()
    expect(parseVplLine('   ')).toBeNull()
  })

  it('rejects an unknown book code', () => {
    expect(parseVplLine('SIR 1:1 Apocryphal text')).toBeNull()
  })

  it('rejects a malformed line', () => {
    expect(parseVplLine('EPH 5 no colon here')).toBeNull()
  })
})

describe('textual-critical omissions', () => {
  const lines = gunzipSync(readFileSync(GZ)).toString('utf8').split(String.fromCharCode(10)).filter(Boolean)

  // WEB follows a critical text, so five verses present in the Textus Receptus
  // appear as a reference with no text. They are well-formed, not corrupt, and
  // the seed skips them: with nothing to compare a quotation against, storing
  // an empty string would score every quote at zero overlap and flag faithful
  // ones as fabrications.
  it('are exactly the five known references', () => {
    const empty = lines
      .filter((l) => !/^([A-Z0-9]{3})\s+(\d+):(\d+)\s+(.+)$/.test(l.trim()))
      .map((l) => l.trim())
    expect(empty).toEqual(['LUK 17:36', 'ACT 8:37', 'ACT 15:34', 'ACT 24:7', 'ROM 16:25'])
  })

  it('are recognised as omissions rather than corruption', () => {
    expect(isOmittedVerse('LUK 17:36 ')).toBe(true)
    expect(isOmittedVerse('EPH 5:25 Husbands, love your wives')).toBe(false)
    expect(isOmittedVerse('garbage')).toBe(false)
  })

  it('leaves the seeded count five short of the line count', () => {
    expect(readCorpus().verses.length).toBe(lines.length - 5)
    expect(readCorpus().omitted).toBe(5)
  })
})
