/**
 * @jest-environment node
 */

/**
 * Scripture, and claims about Scripture.
 *
 * The property under test is the one the whole feature is for: a reader can
 * never be shown wording as the text of Scripture unless the verified corpus
 * holds that wording. A curator who mis-remembers a verse must not be able to
 * put their version in front of a young preacher learning the subject.
 *
 * So the central test writes a SCRIPTURE row whose stored `argument` is a
 * plausible but wrong rendering of the verse, and asserts that text never
 * appears in the output. The corpus text is what appears, or nothing does.
 */
import {
  canonicaliseCitations,
  countByKind,
  describeKind,
  isInterpretation,
  isScripture,
  resolveEvidence,
  type StoredEvidence,
} from '@/lib/theology/evidence'
import type { BriefVerse } from '@/lib/theology/types'

const MATT_19_9 =
  'I tell you that whoever puts away his wife, except for sexual immorality, and marries another, commits adultery; and he who marries her when she is put away commits adultery.'
const ONE_COR_7_15 =
  "Yet if the unbeliever departs, let there be separation. The brother or the sister is not under bondage in such cases, but God has called us in peace."

function corpus(entries: Record<string, string>) {
  return async (citations: string[]) => {
    const map = new Map<string, BriefVerse>()
    for (const citation of citations) {
      const text = entries[citation]
      if (text) {
        map.set(citation, {
          citation,
          text,
          translation: 'WEB',
          licenseNote: 'World English Bible, public domain',
        })
      }
    }
    return map
  }
}

describe('canonicaliseCitations', () => {
  it('collapses the spellings of one reference into one citation', () => {
    // Without this, the contested-passage analysis would miss an overlap
    // whenever two curators spelled a reference differently -- the most likely
    // way for it to be quietly wrong.
    const { canonical } = canonicaliseCitations([
      '1 Corinthians 7:15',
      '1Co 7:15',
      'First Corinthians 7:15',
    ])
    expect(canonical).toEqual(['1 Corinthians 7:15'])
  })

  it('reports a reference naming no recognised book rather than normalising it', () => {
    const { canonical, unparseable } = canonicaliseCitations(['Genesys 1:1', 'Matthew 19:9'])
    expect(canonical).toEqual(['Matthew 19:9'])
    expect(unparseable).toEqual(['Genesys 1:1'])
  })

  it('ignores blank entries', () => {
    expect(canonicaliseCitations(['', '   ']).canonical).toEqual([])
  })
})

describe('kind predicates', () => {
  it('treats everything but SCRIPTURE as a claim about Scripture', () => {
    expect(isScripture('SCRIPTURE')).toBe(true)
    for (const kind of ['INTERPRETATION', 'INFERENCE', 'LEXICAL', 'TRADITION'] as const) {
      expect(isScripture(kind)).toBe(false)
      expect(isInterpretation(kind)).toBe(true)
    }
  })

  it('labels each kind so the distinction survives being read quickly', () => {
    // "Interpretation" alone gets skimmed past; the label says what it means.
    expect(describeKind('INTERPRETATION')).toContain('reading of the passage')
    expect(describeKind('SCRIPTURE')).toContain('verified')
  })
})

describe('resolveEvidence', () => {
  const resolve = corpus({ 'Matthew 19:9': MATT_19_9, '1 Corinthians 7:15': ONE_COR_7_15 })

  it('serves a SCRIPTURE row from the corpus and discards the stored wording', async () => {
    const mangled = 'Whoever divorces his wife for any reason and remarries commits adultery.'
    const rows: StoredEvidence[] = [
      {
        id: 'e1',
        kind: 'SCRIPTURE',
        citations: ['Matthew 19:9'],
        // A curator's remembered version. Plausible, and not what the verse says.
        argument: mangled,
        holderId: null,
      },
    ]

    const [evidence] = await resolveEvidence(rows, resolve)

    expect(evidence.argument).toBe('')
    expect(JSON.stringify(evidence)).not.toContain(mangled)
    expect(evidence.verses[0].text).toBe(MATT_19_9)
  })

  it('drops a SCRIPTURE row whose citations the corpus cannot vouch for', async () => {
    // Its content WAS the verse, and the verse does not exist here. There is
    // nothing left to show, and showing the curator's wording instead is the
    // exact failure this module prevents.
    const out = await resolveEvidence(
      [{ id: 'e1', kind: 'SCRIPTURE', citations: ['Hezekiah 3:16'], argument: 'x', holderId: null }],
      resolve
    )
    expect(out).toEqual([])
  })

  it('keeps an interpretation whose reference is mistyped, and names the reference', async () => {
    // Somebody's reasoning is still their reasoning when one of its references
    // is wrong. Cutting it would remove a real position from the comparison
    // over a typo.
    const [evidence] = await resolveEvidence(
      [
        {
          id: 'e1',
          kind: 'INTERPRETATION',
          citations: ['Matthew 19:9', 'Genesys 1:1'],
          argument: 'The exception clause names one ground and no others.',
          holderId: 'h1',
        },
      ],
      resolve
    )

    expect(evidence.argument).toBe('The exception clause names one ground and no others.')
    expect(evidence.verses.map((v) => v.citation)).toEqual(['Matthew 19:9'])
    expect(evidence.unresolvedCitations).toEqual(['Genesys 1:1'])
  })

  it('looks the corpus up once for citations repeated across rows', async () => {
    // A brief with six positions and five arguments each would otherwise make
    // thirty round trips for verses that largely repeat.
    const calls: string[][] = []
    const counting = async (citations: string[]) => {
      calls.push(citations)
      return resolve(citations)
    }

    await resolveEvidence(
      [
        { id: 'a', kind: 'INTERPRETATION', citations: ['Matthew 19:9'], argument: 'a', holderId: null },
        { id: 'b', kind: 'INTERPRETATION', citations: ['Matthew 19:9'], argument: 'b', holderId: null },
        { id: 'c', kind: 'INFERENCE', citations: ['1Co 7:15'], argument: 'c', holderId: null },
      ],
      counting
    )

    expect(calls).toHaveLength(1)
    expect(calls[0].sort()).toEqual(['1 Corinthians 7:15', 'Matthew 19:9'])
  })

  it('makes no lookup at all when nothing cites anything', async () => {
    let called = false
    await resolveEvidence(
      [{ id: 'a', kind: 'TRADITION', citations: [], argument: 'Historic practice.', holderId: null }],
      async (c) => {
        called = true
        return resolve(c)
      }
    )
    expect(called).toBe(false)
  })

  it('carries the holder through, so an argument stays attributed', async () => {
    const [evidence] = await resolveEvidence(
      [{ id: 'a', kind: 'LEXICAL', citations: [], argument: 'porneia is narrower.', holderId: 'h7' }],
      resolve
    )
    expect(evidence.holderId).toBe('h7')
  })
})

describe('countByKind', () => {
  it('counts every kind, including the ones at zero', async () => {
    const counts = countByKind([
      { id: 'a', kind: 'SCRIPTURE', argument: '', verses: [], unresolvedCitations: [], holderId: null },
      { id: 'b', kind: 'INTERPRETATION', argument: 'x', verses: [], unresolvedCitations: [], holderId: null },
      { id: 'c', kind: 'INTERPRETATION', argument: 'y', verses: [], unresolvedCitations: [], holderId: null },
    ])
    expect(counts).toEqual({
      SCRIPTURE: 1,
      INTERPRETATION: 2,
      INFERENCE: 0,
      LEXICAL: 0,
      TRADITION: 0,
    })
  })
})
