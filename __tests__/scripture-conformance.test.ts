import { booksForCanon, codesForCanon } from '@/lib/scripture/books'
import { normaliseCitation, parseCitations, formatCitation } from '@/lib/scripture/citations'

/**
 * The scanner and the normaliser must never disagree.
 *
 * Three separate spot fixes failed to hold this. Rather than a fourth list of
 * remembered spellings, generate the space: every book name and code, in three
 * cases, behind every prefix we accept. If normaliseCitation accepts a form,
 * scanning a sentence containing it must yield exactly the same citation.
 */

const CASES = [
  (s: string) => s,
  (s: string) => s.toLowerCase(),
  (s: string) => s.toUpperCase(),
]

const PREFIXES = ['', 'the Gospel of ', 'the Book of ', 'Day 1 ', 'Read ']

function sentence(form: string): string {
  return `Please read ${form} tonight and pray.`
}

describe('scanner and normaliser agree on every accepted spelling', () => {
  const forms: string[] = []
  for (const name of [...booksForCanon('PROTESTANT'), ...codesForCanon('PROTESTANT')]) {
    for (const toCase of CASES) {
      forms.push(`${toCase(name)} 1:1`)
    }
  }

  it('covers the whole registry', () => {
    expect(forms.length).toBe((booksForCanon('PROTESTANT').length + codesForCanon('PROTESTANT').length) * CASES.length)
  })

  it('scans every form to what normaliseCitation returns', () => {
    const mismatches: string[] = []
    for (const form of forms) {
      const direct = normaliseCitation(form)
      if (!direct) continue
      const scanned = parseCitations(sentence(form)).map(formatCitation)
      if (scanned.length !== 1 || scanned[0] !== formatCitation(direct)) {
        mismatches.push(`${JSON.stringify(form)}: normalise=${formatCitation(direct)} scan=${JSON.stringify(scanned)}`)
      }
    }
    expect(mismatches).toEqual([])
  })

  it('scans every ordinal spelling of the numbered books correctly', () => {
    const ordinals: Array<[string, string]> = [
      ['1', '1'], ['2', '2'], ['3', '3'],
      ['1st', '1'], ['2nd', '2'], ['3rd', '3'],
      ['First', '1'], ['Second', '2'], ['Third', '3'],
      ['first', '1'], ['second', '2'], ['third', '3'],
      ['I', '1'], ['II', '2'], ['III', '3'],
      ['i', '1'], ['ii', '2'], ['iii', '3'],
    ]
    const stems = ['John', 'Corinthians', 'Timothy', 'Peter', 'Samuel', 'Kings', 'Chronicles', 'Thessalonians']

    // Case-varied by construction: a spelling that only fails uppercase (or
    // title-cased) must still be caught, not just its literal lowercase form.
    const ordinalCases = (written: string): string[] => [
      written,
      written.toUpperCase(),
      written.charAt(0).toUpperCase() + written.slice(1),
    ]

    const mismatches: string[] = []
    for (const [written, digit] of ordinals) {
      for (const stem of stems) {
        const expected = normaliseCitation(`${digit} ${stem} 2:3`)
        if (!expected) continue
        for (const form of ordinalCases(written)) {
          const scanned = parseCitations(sentence(`${form} ${stem} 2:3`)).map(formatCitation)
          if (scanned.length !== 1 || scanned[0] !== formatCitation(expected)) {
            mismatches.push(`${form} ${stem}: expected ${formatCitation(expected)}, scanned ${JSON.stringify(scanned)}`)
          }
        }
      }
    }
    expect(mismatches).toEqual([])
  })

  it('finds the citation behind every accepted prefix', () => {
    const mismatches: string[] = []
    for (const prefix of PREFIXES) {
      const scanned = parseCitations(`Please read ${prefix}John 3:16 tonight.`).map(formatCitation)
      if (scanned.length !== 1 || scanned[0] !== 'John 3:16') {
        mismatches.push(`${JSON.stringify(prefix)}: ${JSON.stringify(scanned)}`)
      }
    }
    expect(mismatches).toEqual([])
  })
})
