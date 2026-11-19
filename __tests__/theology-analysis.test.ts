/**
 * @jest-environment node
 */

/**
 * Agreement and disagreement, computed honestly.
 *
 * The test that matters most here is a negative one: shared citations are NOT
 * reported as agreement. Two positions arguing from Matthew 19:9 are, nearly
 * always, disagreeing about Matthew 19:9, and an engine that called that
 * common ground would be confidently wrong about the single most important
 * thing it says.
 *
 * So the suite asserts the vocabulary as well as the arithmetic. "Contested"
 * is a claim the data supports; "agreed" is not.
 */
import { analysePositions, briefCaveats, citationsOf, describeMix } from '@/lib/theology/analysis'
import type { BriefEvidence, BriefPosition, BriefVerse } from '@/lib/theology/types'

const MATT_19_9: BriefVerse = {
  citation: 'Matthew 19:9',
  text: 'I tell you that whoever puts away his wife, except for sexual immorality, and marries another, commits adultery.',
  translation: 'WEB',
  licenseNote: 'World English Bible, public domain',
}
const ONE_COR_7_15: BriefVerse = {
  citation: '1 Corinthians 7:15',
  text: 'Yet if the unbeliever departs, let there be separation.',
  translation: 'WEB',
  licenseNote: 'World English Bible, public domain',
}
const MARK_10_11: BriefVerse = {
  citation: 'Mark 10:11',
  text: 'Whoever divorces his wife and marries another commits adultery against her.',
  translation: 'WEB',
  licenseNote: 'World English Bible, public domain',
}

function evidence(partial: Partial<BriefEvidence> & { id: string }): BriefEvidence {
  return {
    kind: 'INTERPRETATION',
    argument: '',
    verses: [],
    unresolvedCitations: [],
    holderId: null,
    ...partial,
  }
}

function position(partial: Partial<BriefPosition> & { id: string; label: string }): BriefPosition {
  return {
    slug: partial.id,
    claim: '',
    summary: null,
    traditionName: null,
    holders: [],
    evidence: [],
    citations: [],
    ...partial,
  }
}

/** The exception-clause view and the permanence view, as they really divide. */
const exceptionClause = position({
  id: 'p1',
  label: 'Exception clause',
  claim: 'Sexual immorality is a ground for divorce and the innocent party may remarry.',
  holders: [
    {
      id: 'h1',
      name: 'A. Preacher',
      role: 'Evangelist',
      stanceNote: null,
      excerpt: null,
      excerptLocator: null,
      sourceId: 's1',
      organisation: {
        id: 'o1',
        name: 'Central congregation',
        kind: 'CONGREGATION',
        traditionName: 'Churches of Christ',
        traditionFamily: 'Restoration Movement',
      },
    },
  ],
  evidence: [
    evidence({ id: 'e1', kind: 'SCRIPTURE', verses: [MATT_19_9] }),
    evidence({
      id: 'e2',
      kind: 'INTERPRETATION',
      verses: [MATT_19_9],
      argument: 'The exception names one ground, and naming it permits what it excepts.',
      holderId: 'h1',
    }),
  ],
})

const permanence = position({
  id: 'p2',
  label: 'Permanence',
  claim: 'A marriage is not dissolved by divorce, so remarriage is adultery in every case.',
  holders: [
    {
      id: 'h2',
      name: 'B. Lecturer',
      role: 'Lecturer',
      stanceNote: 'Holds it as a matter of fellowship.',
      excerpt: null,
      excerptLocator: null,
      sourceId: 's2',
      organisation: {
        id: 'o2',
        name: 'A school of preaching',
        kind: 'SCHOOL_OF_PREACHING',
        traditionName: 'Churches of Christ',
        traditionFamily: 'Restoration Movement',
      },
    },
  ],
  evidence: [
    evidence({
      id: 'e3',
      kind: 'INTERPRETATION',
      verses: [MATT_19_9],
      argument: 'The exception permits separation, not remarriage.',
      holderId: 'h2',
    }),
    evidence({ id: 'e4', kind: 'SCRIPTURE', verses: [MARK_10_11] }),
  ],
})

const desertion = position({
  id: 'p3',
  label: 'Desertion also',
  claim: 'Desertion by an unbeliever frees the believer as well.',
  evidence: [evidence({ id: 'e5', kind: 'INFERENCE', verses: [ONE_COR_7_15], argument: 'Not under bondage.' })],
})

describe('citationsOf', () => {
  it('reads the verified verses, not the raw citation strings', () => {
    // An unresolved citation is a curation defect. Counting it as a contested
    // passage would make two curators' typos look like a dispute.
    const withTypo = position({
      id: 'p9',
      label: 'x',
      evidence: [evidence({ id: 'e9', verses: [MATT_19_9], unresolvedCitations: ['Genesys 1:1'] })],
    })
    expect(citationsOf(withTypo)).toEqual(['Matthew 19:9'])
  })

  it('de-duplicates a verse cited by several arguments', () => {
    expect(citationsOf(exceptionClause)).toEqual(['Matthew 19:9'])
  })
})

describe('analysePositions', () => {
  const analysis = analysePositions([exceptionClause, permanence, desertion])

  it('reports a verse two positions argue from as contested, with both readings', () => {
    expect(analysis.contestedPassages).toHaveLength(1)
    const contested = analysis.contestedPassages[0]
    expect(contested.citation).toBe('Matthew 19:9')
    expect(contested.verse?.text).toBe(MATT_19_9.text)
    expect(contested.readings.map((r) => r.positionLabel)).toEqual([
      'Exception clause',
      'Exception clause',
      'Permanence',
    ])
    expect(contested.readings.map((r) => r.argument)).toContain(
      'The exception permits separation, not remarriage.'
    )
  })

  it('does NOT describe a shared citation as agreement', () => {
    // The central guarantee of this module. Overlap locates the dispute; it
    // does not resolve it.
    const serialised = JSON.stringify(analysis).toLowerCase()
    expect(serialised).not.toContain('agree')
    expect(serialised).not.toContain('consensus')
    expect(Object.keys(analysis)).not.toContain('commonGround')
  })

  it('represents a SCRIPTURE row as citing without comment rather than inventing one', () => {
    const readings = analysis.contestedPassages[0].readings
    const bare = readings.find((r) => r.kind === 'SCRIPTURE')
    expect(bare?.argument).toBe('Cites the passage without comment.')
  })

  it('reports the passages only one position brings', () => {
    expect(analysis.distinctivePassages).toEqual([
      { positionId: 'p2', positionLabel: 'Permanence', citations: ['Mark 10:11'] },
      { positionId: 'p3', positionLabel: 'Desertion also', citations: ['1 Corinthians 7:15'] },
    ])
  })

  it('counts how much of each case is Scripture and how much is reasoning', () => {
    const mix = analysis.evidenceMix.find((m) => m.positionId === 'p1')
    expect(mix?.counts).toEqual({
      SCRIPTURE: 1,
      INTERPRETATION: 1,
      INFERENCE: 0,
      LEXICAL: 0,
      TRADITION: 0,
    })
  })

  it('lists the traditions actually in the brief, de-duplicated', () => {
    expect(analysis.traditionsRepresented).toEqual(['Churches of Christ'])
  })

  it('names a position it cannot show anybody holding', () => {
    // Not a defect to hide: it is the honest statement that the brief lists a
    // view with no reachable attribution behind it.
    expect(analysis.positionsWithoutReachableHolder).toEqual(['Desertion also'])
  })

  it('returns an empty analysis for no positions rather than throwing', () => {
    const empty = analysePositions([])
    expect(empty.contestedPassages).toEqual([])
    expect(empty.traditionsRepresented).toEqual([])
  })

  it('reports nothing as contested when no two positions share a passage', () => {
    const apart = analysePositions([desertion, position({ id: 'p4', label: 'Other', evidence: [evidence({ id: 'e6', verses: [MARK_10_11] })] })])
    expect(apart.contestedPassages).toEqual([])
    expect(apart.distinctivePassages).toHaveLength(2)
  })
})

describe('briefCaveats', () => {
  const analysis = analysePositions([exceptionClause, permanence])

  it('always says the brief is a corpus and not the state of Christian thought', () => {
    const caveats = briefCaveats({
      positions: [exceptionClause, permanence],
      analysis,
      ownMaterialOnly: false,
      sourceCount: 2,
      hasEditorialSummary: true,
    })
    expect(caveats[0]).toContain('curated corpus')
  })

  it('warns that a single curated position is a gap, not consensus', () => {
    const caveats = briefCaveats({
      positions: [exceptionClause],
      analysis: analysePositions([exceptionClause]),
      ownMaterialOnly: false,
      sourceCount: 1,
      hasEditorialSummary: true,
    })
    expect(caveats.join(' ')).toContain('Only one position')
    expect(caveats.join(' ')).toContain('One source is not a survey')
  })

  it('says so when the reader is limited to their own church', () => {
    const caveats = briefCaveats({
      positions: [exceptionClause, permanence],
      analysis,
      ownMaterialOnly: true,
      sourceCount: 2,
      hasEditorialSummary: true,
    })
    expect(caveats.join(' ')).toContain('its own material')
  })

  it('says when nothing has been judged, only counted', () => {
    const caveats = briefCaveats({
      positions: [exceptionClause, permanence],
      analysis,
      ownMaterialOnly: false,
      sourceCount: 2,
      hasEditorialSummary: false,
    })
    expect(caveats.join(' ')).toContain('counted, not judged')
  })

  it('says when the positions share no passage to compare', () => {
    const apart = analysePositions([desertion])
    const caveats = briefCaveats({
      positions: [desertion, position({ id: 'p5', label: 'Other' })],
      analysis: apart,
      ownMaterialOnly: false,
      sourceCount: 2,
      hasEditorialSummary: true,
    })
    expect(caveats.join(' ')).toContain('share none')
  })
})

describe('describeMix', () => {
  it('reads as English in the singular and the plural', () => {
    expect(
      describeMix({ SCRIPTURE: 1, INTERPRETATION: 1, INFERENCE: 0, LEXICAL: 0, TRADITION: 0 })
    ).toBe('1 passage, 1 argument about them')
    expect(
      describeMix({ SCRIPTURE: 3, INTERPRETATION: 2, INFERENCE: 1, LEXICAL: 0, TRADITION: 0 })
    ).toBe('3 passages, 3 arguments about them')
  })
})
