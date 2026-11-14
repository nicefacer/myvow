/**
 * @jest-environment node
 */

/**
 * The prompt context a brief produces.
 *
 * Two properties, and both are the point of the feature rather than details of
 * it.
 *
 * The model is told not to resolve the disagreement. A brief exists because a
 * subject has more than one defensible reading held by serious people; an
 * assistant that reads the brief and then announces the answer has destroyed
 * the thing it was given. The instruction is asserted here because it is the
 * kind of negative instruction that gets edited out as redundant.
 *
 * Verse wording appears exactly once, in the scripture block. Repeating it per
 * position would be four chances to get wrong the one thing on the page that
 * must be word-perfect, so the SCRIPTURE arguments reference it instead.
 */
import { buildComparisonGrounding } from '@/lib/theology/grounding'
import type { ComparisonBrief, BriefVerse } from '@/lib/theology/types'

const MATT_19_9: BriefVerse = {
  citation: 'Matthew 19:9',
  text: 'I tell you that whoever puts away his wife, except for sexual immorality, and marries another, commits adultery.',
  translation: 'WEB',
  licenseNote: 'World English Bible, public domain',
}

function brief(overrides: Partial<ComparisonBrief> = {}): ComparisonBrief {
  return {
    provenance: {
      question: { id: 'q1', slug: 'divorce-and-remarriage', title: 'Divorce and remarriage', summary: null },
      query: 'divorce and remarriage',
      bands: ['TENANT', 'SHARED_RESEARCH', 'PUBLIC'],
      ownMaterialOnly: false,
      empty: false,
      caveats: ['This brief is the state of a curated corpus.'],
    },
    scripture: [MATT_19_9],
    positions: [
      {
        id: 'p1',
        slug: 'exception-clause',
        label: 'Exception clause',
        claim: 'Sexual immorality is a ground, and the innocent party may remarry.',
        summary: null,
        traditionName: 'Churches of Christ',
        holders: [
          {
            id: 'h1',
            name: 'A. Preacher',
            role: 'Evangelist',
            stanceNote: 'Holds it as a permissible reading.',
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
          {
            id: 'e1',
            kind: 'SCRIPTURE',
            argument: '',
            verses: [MATT_19_9],
            unresolvedCitations: [],
            holderId: null,
          },
          {
            id: 'e2',
            kind: 'INTERPRETATION',
            argument: 'Naming the exception permits what it excepts.',
            verses: [MATT_19_9],
            unresolvedCitations: [],
            holderId: 'h1',
          },
        ],
        citations: ['Matthew 19:9'],
      },
      {
        id: 'p2',
        slug: 'permanence',
        label: 'Permanence',
        claim: 'Remarriage after divorce is adultery in every case.',
        summary: null,
        traditionName: null,
        holders: [],
        evidence: [
          {
            id: 'e3',
            kind: 'INTERPRETATION',
            argument: 'The exception permits separation, not remarriage.',
            verses: [MATT_19_9],
            unresolvedCitations: [],
            holderId: null,
          },
        ],
        citations: ['Matthew 19:9'],
      },
    ],
    passages: [],
    sources: [],
    analysis: {
      contestedPassages: [
        {
          citation: 'Matthew 19:9',
          verse: MATT_19_9,
          readings: [
            {
              positionId: 'p1',
              positionLabel: 'Exception clause',
              kind: 'INTERPRETATION',
              argument: 'Naming the exception permits what it excepts.',
            },
            {
              positionId: 'p2',
              positionLabel: 'Permanence',
              kind: 'INTERPRETATION',
              argument: 'The exception permits separation, not remarriage.',
            },
          ],
        },
      ],
      distinctivePassages: [],
      evidenceMix: [],
      traditionsRepresented: ['Churches of Christ'],
      positionsWithoutReachableHolder: ['Permanence'],
    },
    sharedConvictions: ['Marriage is instituted by God and is not a private arrangement.'],
    openDisagreements: ['Whether the exception clause permits remarriage or only separation.'],
    ...overrides,
  }
}

describe('buildComparisonGrounding', () => {
  const context = buildComparisonGrounding(brief()) as string

  it('returns null rather than an empty block when there is nothing to ground on', () => {
    const nothing = buildComparisonGrounding(
      brief({ scripture: [], positions: [], passages: [] })
    )
    expect(nothing).toBeNull()
  })

  it('tells the model not to decide which position is correct', () => {
    expect(context).toContain('Do NOT decide which position is correct')
  })

  it('tells the model not to imply a majority or treat the order as a ranking', () => {
    // Said a second way on purpose: one phrasing of a negative instruction is
    // routinely optimised away.
    expect(context).toContain('Do NOT imply that one position is the majority')
    expect(context).toContain('do not treat the order above as a ranking')
  })

  it('gives the verse wording exactly once', () => {
    const occurrences = context.split(MATT_19_9.text).length - 1
    expect(occurrences).toBe(1)
  })

  it('instructs that a verse be quoted only in the given wording', () => {
    expect(context).toContain('quote these exactly or not at all')
  })

  it('states each position as a claim, with its holders named', () => {
    expect(context).toContain('Exception clause')
    expect(context).toContain('A. Preacher, Evangelist, Central congregation (Churches of Christ)')
    expect(context).toContain('Holds it as a permissible reading')
  })

  it('says plainly when nobody reachable holds a position', () => {
    expect(context).toContain('no source in this reader\'s scope names anybody holding it')
  })

  it('references rather than restates a SCRIPTURE argument', () => {
    expect(context).toContain('Scripture cited: Matthew 19:9')
  })

  it('labels an interpretation as a reading rather than as the passage', () => {
    expect(context).toContain('Interpretation -- a reading of the passage on Matthew 19:9')
  })

  it('sets the contested passage out with both readings', () => {
    expect(context).toContain('WHERE THEY READ THE SAME TEXT DIFFERENTLY')
    expect(context).toContain('Exception clause: Naming the exception permits what it excepts.')
    expect(context).toContain('Permanence: The exception permits separation, not remarriage.')
  })

  it('marks the editorial statements as written by a curator, not computed', () => {
    expect(context).toContain('STATED SHARED CONVICTIONS (written by a human curator, not computed)')
    expect(context).toContain('STATED OPEN DISAGREEMENTS (written by a human curator, not computed)')
  })

  it('keeps the quotation-and-citation rule the scripture verifier needs', () => {
    // The verifier judges any quotation sharing a sentence with a citation as
    // that verse. A correctly attributed quotation should not be lost to that.
    expect(context).toContain('Put a quotation and a Bible reference in separate sentences')
  })

  it('keeps the pastoral and clinical lanes apart', () => {
    expect(context).toContain('not clinical guidance')
  })

  it('passes the brief\'s own limits through', () => {
    expect(context).toContain('LIMITS OF THIS BRIEF')
    expect(context).toContain('curated corpus')
  })

  it('marks a reader\'s own congregation when a passage comes from it', () => {
    const withOwn = buildComparisonGrounding(
      brief({
        passages: [
          {
            sourceId: 's9',
            sourceTitle: 'A Sunday sermon',
            author: 'C. Minister',
            kind: 'SERMON',
            organisationName: 'Central congregation',
            traditionName: null,
            content: 'What the Lord said about marriage.',
            locator: null,
            similarity: 0.8,
            isOwnChurch: true,
          },
        ],
      })
    ) as string
    expect(withOwn).toContain("[this reader's own congregation]")
  })

  it('bounds how much of one position reaches the prompt', () => {
    const many = brief()
    many.positions[0].evidence = Array.from({ length: 10 }, (_, i) => ({
      id: `x${i}`,
      kind: 'INFERENCE' as const,
      argument: `argument ${i}`,
      verses: [],
      unresolvedCitations: [],
      holderId: null,
    }))
    const bounded = buildComparisonGrounding(many) as string
    expect(bounded).toContain('4 further arguments not shown')
    expect(bounded).not.toContain('argument 9')
  })
})
