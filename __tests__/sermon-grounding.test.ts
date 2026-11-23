import { buildSermonGrounding, libraryVoice } from '@/lib/sermons/grounding'

const hit = {
  sermonId: 's1',
  sermonTitle: 'Covenant Love',
  author: 'Pastor Ade',
  ordinal: 3,
  content: 'Forgiveness is a decision before it is a feeling.',
  similarity: 0.91,
  // Retrieval is hybrid: a hit carries the fused score it was ordered by and
  // the arms that found it. The grounding builder reads neither, which is why
  // these are a constant here rather than varied per case.
  fusedScore: 0.032,
  foundBy: ['vector' as const, 'keyword' as const],
}

describe('buildSermonGrounding', () => {
  it('returns null with no hits, so the prompt is unchanged', () => {
    expect(buildSermonGrounding([], 'CHURCH')).toBeNull()
  })

  // Attribution is the requirement, not a nicety. A doctrinal claim put in
  // MyVow's own voice and attributed to nobody is a misrepresentation of what
  // a church teaches, and the church has a real complaint about it.
  it('REGRESSION: attributes every passage to its sermon and preacher', () => {
    const text = buildSermonGrounding([hit], 'CHURCH') as string
    expect(text).toContain('Covenant Love')
    expect(text).toContain('Pastor Ade')
    expect(text).toContain(hit.content)
  })

  it('instructs the model to quote and attribute rather than assert', () => {
    const text = buildSermonGrounding([hit], 'CHURCH') as string
    expect(text).toMatch(/cite|quote|attribut/i)
  })

  // The clinical and pastoral lanes are kept apart everywhere else in this
  // codebase. Scripture-derived material arriving as clinical guidance would
  // quietly undo that.
  it('REGRESSION: does not present the passages as clinical advice', () => {
    const text = buildSermonGrounding([hit], 'CHURCH') as string
    expect(text).not.toMatch(/diagnos|clinical advice|treatment plan|therapy plan/i)
    expect(text).toMatch(/pastoral|teaching|preach/i)
  })

  it('handles a missing preacher without printing null', () => {
    const text = buildSermonGrounding([{ ...hit, author: null }], 'CHURCH') as string
    expect(text).toContain('Covenant Love')
    expect(text).not.toMatch(/\bnull\b/)
  })

  it('includes every hit it is given', () => {
    const text = buildSermonGrounding(
      [hit, { ...hit, sermonId: 's2', sermonTitle: 'Second Sermon', content: 'Another passage.' }],
      'CHURCH'
    ) as string
    expect(text).toContain('Covenant Love')
    expect(text).toContain('Second Sermon')
    expect(text).toContain('Another passage.')
  })

  // The verifier judges any quotation beside a citation as that verse. A
  // correctly attributed quotation of the preacher survives only in a
  // sentence of its own, so the model has to be told.
  it("tells the model to keep the preacher's words out of a sentence with a Bible reference", () => {
    const text = buildSermonGrounding([hit], 'CHURCH') as string
    expect(text).toMatch(/sentence of their own, with no Bible reference/)
  })

  it('tells the model it may have nothing relevant, so it does not force a citation', () => {
    const text = buildSermonGrounding([hit], 'CHURCH') as string
    expect(text).toMatch(/if .*(not|nothing|none)|only if|when .*relevant/i)
  })
})

/**
 * The wording that varies by library, and the two things that must not.
 *
 * A seminary and a person reading on their own are not congregations. Calling
 * their collection "your church's preaching" is not a tone problem: it tells
 * them something untrue about their own life, in the prompt that shapes every
 * answer they get.
 */
describe('the library each member is told they are reading', () => {
  const KINDS = ['CHURCH', 'INSTITUTION', 'INDIVIDUAL'] as const

  it('calls a congregation a church and nothing else a church', () => {
    expect(buildSermonGrounding([hit], 'CHURCH')).toContain("church's preaching")
    expect(buildSermonGrounding([hit], 'INSTITUTION')).not.toMatch(/church|congregation|preacher/i)
    expect(buildSermonGrounding([hit], 'INDIVIDUAL')).not.toMatch(/church|congregation|preacher/i)
  })

  it('names an institution its institution, and an individual their own library', () => {
    expect(buildSermonGrounding([hit], 'INSTITUTION')).toContain("institution's library")
    expect(buildSermonGrounding([hit], 'INDIVIDUAL')).toContain('OWN library')
  })

  // An unreadable owner must cost precision, never accuracy: ownerKindFor
  // returns null for a missing owner and for a database that will not answer,
  // and the wording it falls back to has to be true of every kind.
  it('REGRESSION: falls back to wording that is true of any library', () => {
    const text = buildSermonGrounding([hit], null) as string
    expect(text).toContain('OWN library')
    expect(text).not.toMatch(/church|congregation|preacher|institution/i)
  })

  // The attribution sentence names a title and a byline together. Picking one
  // and forgetting the other yields "by document title and preacher", which is
  // how this sort of substitution usually goes wrong.
  it('keeps the item and the byline in step', () => {
    for (const kind of [...KINDS, null]) {
      const v = libraryVoice(kind)
      const text = buildSermonGrounding([hit], kind) as string
      expect(text).toContain(`by ${v.item} title and ${v.byline}`)
      expect(text).toContain(`Put the ${v.item} title and any of the ${v.byline}'s words`)
    }
  })

  // The clinical boundary and the attribution rule are liability, not wording.
  // They are the same for every kind of library, and a new kind added to the
  // table must not be able to drop either.
  it('REGRESSION: keeps the clinical boundary and attribution for every kind', () => {
    for (const kind of [...KINDS, null]) {
      const text = buildSermonGrounding([hit], kind) as string
      expect(text).toContain('It is not clinical guidance, and it never replaces')
      expect(text).toContain('professional care')
      expect(text).toMatch(/Never\n?\s*present this teaching as your own words/)
      expect(text).toMatch(/sentence of their own, with no Bible reference/)
      expect(text).not.toMatch(/diagnos|clinical advice|treatment plan|therapy plan/i)
    }
  })

  it('attributes the passage itself whatever kind of library it came from', () => {
    for (const kind of [...KINDS, null]) {
      const text = buildSermonGrounding([hit], kind) as string
      expect(text).toContain('Covenant Love')
      expect(text).toContain('Pastor Ade')
      expect(text).toContain(hit.content)
    }
  })
})
