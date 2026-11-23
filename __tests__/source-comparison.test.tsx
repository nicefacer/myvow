import { render, screen } from '@testing-library/react'
import {
  comparisonScope,
  groupBySource,
  MAX_COMPARED_SOURCES,
  sourceLabel,
  sourcesBlock,
  withSourceScope,
} from '@/lib/knowledge/comparison'
import { SourceComparison } from '@/components/chatrestore/SourceComparison'
import { covenantResponseSchemaFor } from '@/lib/covenant-response-schema'
import { buildSermonGrounding } from '@/lib/sermons/grounding'

/**
 * Source comparison: what was compared, attributed to whom, and what was not.
 *
 * The property this file is mostly about is the one a reader will be tempted
 * to call a detail: a comparison is never shown without a statement of what
 * was compared. MyVow searches one library by design, so "these sources agree"
 * is a claim it can make and "there is no disagreement about this" is not. A
 * congregation that has uploaded one preacher sees agreement every time, and a
 * panel reporting that without saying what was searched turns a fact about
 * their uploads into a fact about Christian teaching.
 */
function hit(over: Partial<Record<string, unknown>> = {}) {
  return {
    sermonId: 'doc-1',
    sermonTitle: 'Covenant Love',
    author: 'Pastor Ade',
    ordinal: 0,
    content: 'Forgiveness is a decision before it is a feeling.',
    similarity: 0.9,
    fusedScore: 0.03,
    foundBy: ['vector' as const],
    ...over,
  } as never
}

describe('groupBySource', () => {
  it('puts two passages from one document under one source', () => {
    const groups = groupBySource([hit(), hit({ ordinal: 4, content: 'Second passage.' })])
    expect(groups).toHaveLength(1)
    expect(groups[0].passages).toHaveLength(2)
    expect(groups[0].label).toBe('"Covenant Love" by Pastor Ade')
  })

  it('keeps separate documents separate, in retrieval order', () => {
    const groups = groupBySource([
      hit({ sermonId: 'b', sermonTitle: 'Second', author: 'Pastor Bo' }),
      hit(),
    ])
    expect(groups.map((g) => g.documentId)).toEqual(['b', 'doc-1'])
  })

  // Retrieval order is kept rather than sorted: the first source answered the
  // question best, and reordering would change which one the model treats as
  // the main voice.
  it('orders passages within a source by their place in the document', () => {
    const groups = groupBySource([
      hit({ ordinal: 7, content: 'Later.' }),
      hit({ ordinal: 2, content: 'Earlier.' }),
    ])
    expect(groups[0].passages.map((p) => p.ordinal)).toEqual([2, 7])
  })

  it('labels a document with no author without printing null', () => {
    const groups = groupBySource([hit({ author: null })])
    expect(groups[0].label).toBe('"Covenant Love"')
    expect(groups[0].label).not.toMatch(/null/)
  })

  it('bounds how many sources one answer may compare', () => {
    const many = Array.from({ length: MAX_COMPARED_SOURCES + 4 }, (_, i) =>
      hit({ sermonId: `d${i}`, sermonTitle: `Doc ${i}` })
    )
    expect(groupBySource(many)).toHaveLength(MAX_COMPARED_SOURCES)
  })

  it('returns nothing for nothing', () => {
    expect(groupBySource([])).toEqual([])
  })
})

describe('comparisonScope', () => {
  // The sentence, and specifically its second half.
  it('REGRESSION: says what was searched and that nothing else was', () => {
    const groups = groupBySource([
      hit(),
      hit({ sermonId: 'b', sermonTitle: 'Second', author: 'Pastor Bo' }),
    ])
    const scope = comparisonScope(groups)
    expect(scope.sources).toBe(2)
    expect(scope.authors).toBe(2)
    expect(scope.statement).toContain('2 documents by 2 authors')
    expect(scope.statement).toContain('all from your own library')
    expect(scope.statement).toContain('Nothing outside it was searched')
    expect(scope.statement).toContain('not that no other view exists')
  })

  it('counts one document and one author in the singular', () => {
    expect(comparisonScope(groupBySource([hit()])).statement).toContain('1 document by one author')
  })

  it('does not claim an author for an unattributed document', () => {
    const scope = comparisonScope(groupBySource([hit({ author: null })]))
    expect(scope.authors).toBe(0)
    expect(scope.statement).toContain('with no named author')
  })

  // Two passages by the same preacher are one voice, so the sentence must not
  // report two authors and imply a comparison that did not happen.
  it('counts authors, not passages', () => {
    const scope = comparisonScope(
      groupBySource([hit(), hit({ sermonId: 'b', sermonTitle: 'Second' })])
    )
    expect(scope.sources).toBe(2)
    expect(scope.authors).toBe(1)
  })

  // The wording is true of a congregation, an institution and a person alike,
  // so it cannot address the wrong kind of library.
  it('names no kind of library it might get wrong', () => {
    const scope = comparisonScope(groupBySource([hit()]))
    expect(scope.statement).not.toMatch(/church|congregation|institution|parish/i)
  })
})

describe('sourcesBlock', () => {
  it('numbers sources and letters their passages', () => {
    const block = sourcesBlock(
      groupBySource([
        hit(),
        hit({ ordinal: 3, content: 'Second passage.' }),
        hit({ sermonId: 'b', sermonTitle: 'Second', author: 'Pastor Bo', content: 'Other.' }),
      ])
    )
    expect(block).toContain('[Source 1] "Covenant Love" by Pastor Ade')
    expect(block).toContain('(a)')
    expect(block).toContain('(b) "Second passage."')
    expect(block).toContain('[Source 2] "Second" by Pastor Bo')
  })
})

describe('the grounding block', () => {
  const two = [hit(), hit({ sermonId: 'b', sermonTitle: 'Second', author: 'Pastor Bo' })]

  it('REGRESSION: tells the model to name disagreement rather than resolve it', () => {
    const text = buildSermonGrounding(two, 'CHURCH') as string
    // Matched across the block's line wrapping: the text is laid out in fixed
    // width lines, so the sentences break mid-phrase.
    expect(text).toContain('Where two sources above say different things, say so')
    expect(text).toMatch(/Attribute each\s+position to its own source/)
    expect(text).toMatch(/with that source's own citations/)
    expect(text).toMatch(/Do not\s+choose between them/)
    expect(text).toMatch(/do not blend them into a position neither\s+source holds/)
  })

  // The limit belongs in the prompt as well as the panel: this is the text the
  // model reads before deciding whether to report a disagreement or quietly
  // resolve one, and whether to say "there is no disagreement".
  it('REGRESSION: carries the scope statement into the prompt', () => {
    const text = buildSermonGrounding(two, 'CHURCH') as string
    expect(text).toContain('Nothing outside it was searched')
  })

  it('groups passages by source rather than listing them flat', () => {
    const text = buildSermonGrounding(two, 'CHURCH') as string
    expect(text).toContain('[Source 1]')
    expect(text).toContain('[Source 2]')
  })
})

describe('withSourceScope', () => {
  it('sets the statement when the sources differ', () => {
    const turn = withSourceScope({ source_comparison: { differs: true, positions: [] } }, 'S') as {
      source_comparison_scope?: string
    }
    expect(turn.source_comparison_scope).toBe('S')
  })

  // A scope line on a turn with nothing to compare is a caption with no
  // picture, and a member shown no positions needs no explanation of them.
  it('leaves a turn alone when the sources do not differ', () => {
    const turn = withSourceScope({ source_comparison: { differs: false } }, 'S') as {
      source_comparison_scope?: string
    }
    expect(turn.source_comparison_scope).toBeUndefined()
  })

  it('leaves a turn with no comparison alone', () => {
    const turn = withSourceScope({ acknowledgement: 'x' }, 'S') as Record<string, unknown>
    expect(turn.source_comparison_scope).toBeUndefined()
  })

  it('passes a null or missing turn straight through', () => {
    expect(withSourceScope(null, 'S')).toBeNull()
    expect(withSourceScope(undefined, 'S')).toBeUndefined()
  })
})

describe('the response schema', () => {
  const LABELS = ['"Covenant Love" by Pastor Ade', '"Second" by Pastor Bo']
  const schema = covenantResponseSchemaFor(['Ephesians 5:25'], [], LABELS)
  const field = schema.shape.source_comparison

  // The move this schema makes everywhere: unrepresentable rather than
  // discouraged. A fabricated attribution has no corpus to catch it -- unlike
  // a fabricated verse -- so the enum is the only thing standing between a
  // model and a position invented for a named pastor.
  it('REGRESSION: refuses a position attributed to a source nobody supplied', () => {
    const ok = field.safeParse({
      differs: true,
      positions: [{ source: LABELS[0], position: 'He says forgive first.', citations: [] }],
    })
    expect(ok.success).toBe(true)

    const invented = field.safeParse({
      differs: true,
      positions: [
        { source: '"Invented Sermon" by Pastor Nobody', position: 'He says so.', citations: [] },
      ],
    })
    expect(invented.success).toBe(false)
  })

  it('REGRESSION: refuses a citation inside a position that retrieval did not supply', () => {
    const ok = field.safeParse({
      differs: true,
      positions: [{ source: LABELS[1], position: 'She says wait.', citations: ['Ephesians 5:25'] }],
    })
    expect(ok.success).toBe(true)

    const offAllowlist = field.safeParse({
      differs: true,
      positions: [{ source: LABELS[1], position: 'She says wait.', citations: ['Jude 1:4'] }],
    })
    expect(offAllowlist.success).toBe(false)
  })

  // With nothing retrieved there is nothing to attribute, and the right shape
  // for that is a field that can only ever be empty.
  it('REGRESSION: allows no positions at all when no sources were supplied', () => {
    const none = covenantResponseSchemaFor([], [], []).shape.source_comparison
    expect(none.safeParse({ differs: false, positions: [] }).success).toBe(true)
    expect(
      none.safeParse({
        differs: true,
        positions: [{ source: 'anything', position: 'x', citations: [] }],
      }).success
    ).toBe(false)
  })

  // The scope sentence is a statement of fact about which library was
  // searched. A model writing its own version could widen it from one
  // congregation's two sermons to the whole of Christian teaching.
  it('REGRESSION: will not let the model author the scope statement', () => {
    const scope = schema.shape.source_comparison_scope
    expect(scope.safeParse(null).success).toBe(true)
    expect(scope.safeParse('Compared every church in the world.').success).toBe(false)
  })

  it('bounds a position so it cannot crowd out the answer', () => {
    const tooLong = field.safeParse({
      differs: true,
      positions: [{ source: LABELS[0], position: 'x'.repeat(601), citations: [] }],
    })
    expect(tooLong.success).toBe(false)
  })
})

describe('the panel', () => {
  const differing = {
    differs: true,
    positions: [
      { source: '"Covenant Love" by Pastor Ade', position: 'Forgive first.', citations: ['Ephesians 5:25'] },
      { source: '"Second" by Pastor Bo', position: 'Wait for safety first.', citations: [] },
    ],
  }
  const SCOPE = 'Compared 2 documents by 2 authors, all from your own library.'

  it('shows each position with its own source and citations', () => {
    render(<SourceComparison comparison={differing} scope={SCOPE} />)
    const panel = screen.getByTestId('source-comparison')
    expect(panel).toHaveTextContent('"Covenant Love" by Pastor Ade')
    expect(panel).toHaveTextContent('Forgive first.')
    expect(panel).toHaveTextContent('Ephesians 5:25')
    expect(panel).toHaveTextContent('Wait for safety first.')
  })

  it('REGRESSION: states what was compared whenever it states a disagreement', () => {
    render(<SourceComparison comparison={differing} scope={SCOPE} />)
    expect(screen.getByTestId('source-comparison-scope')).toHaveTextContent(SCOPE)
  })

  // Leaving the sentence out is not a tidier version of this panel: it is a
  // different and larger claim. So no sentence, no panel.
  it('REGRESSION: renders nothing at all without a scope statement', () => {
    const { container } = render(<SourceComparison comparison={differing} scope={null} />)
    expect(container).toBeEmptyDOMElement()
    const blank = render(<SourceComparison comparison={differing} scope="   " />)
    expect(blank.container).toBeEmptyDOMElement()
  })

  it('renders nothing when the sources agree', () => {
    const { container } = render(
      <SourceComparison comparison={{ differs: false, positions: [] }} scope={SCOPE} />
    )
    expect(container).toBeEmptyDOMElement()
  })

  // "They differ" with nobody behind it is the claim this panel exists not to
  // make.
  it('REGRESSION: renders nothing for a disagreement with no position attributed', () => {
    const { container } = render(
      <SourceComparison comparison={{ differs: true, positions: [] }} scope={SCOPE} />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing when there is no comparison', () => {
    const { container } = render(<SourceComparison comparison={null} scope={SCOPE} />)
    expect(container).toBeEmptyDOMElement()
  })
})
