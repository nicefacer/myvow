import { buildSermonGrounding, sermonSourceLabels } from '@/lib/sermons/grounding'

const hit = {
  sermonId: 's1',
  sermonTitle: 'Covenant Love',
  preacher: 'Pastor Ade',
  ordinal: 3,
  content: 'Forgiveness is a decision before it is a feeling.',
  similarity: 0.91,
}

describe('buildSermonGrounding', () => {
  it('returns null with no hits, so the prompt is unchanged', () => {
    expect(buildSermonGrounding([])).toBeNull()
  })

  // Attribution is the requirement, not a nicety. A doctrinal claim put in
  // MyVow's own voice and attributed to nobody is a misrepresentation of what
  // a church teaches, and the church has a real complaint about it.
  it('REGRESSION: attributes every passage to its sermon and preacher', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).toContain('Covenant Love')
    expect(text).toContain('Pastor Ade')
    expect(text).toContain(hit.content)
  })

  it('instructs the model to quote and attribute rather than assert', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).toMatch(/cite|quote|attribut/i)
  })

  // The clinical and pastoral lanes are kept apart everywhere else in this
  // codebase. Scripture-derived material arriving as clinical guidance would
  // quietly undo that.
  it('REGRESSION: does not present the passages as clinical advice', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).not.toMatch(/diagnos|clinical advice|treatment plan|therapy plan/i)
    expect(text).toMatch(/pastoral|teaching|preach/i)
  })

  it('handles a missing preacher without printing null', () => {
    const text = buildSermonGrounding([{ ...hit, preacher: null }]) as string
    expect(text).toContain('Covenant Love')
    expect(text).not.toMatch(/\bnull\b/)
  })

  it('includes every hit it is given', () => {
    const text = buildSermonGrounding([
      hit,
      { ...hit, sermonId: 's2', sermonTitle: 'Second Sermon', content: 'Another passage.' },
    ]) as string
    expect(text).toContain('Covenant Love')
    expect(text).toContain('Second Sermon')
    expect(text).toContain('Another passage.')
  })

  // The verifier judges any quotation beside a citation as that verse. A
  // correctly attributed quotation of the preacher survives only in a
  // sentence of its own, so the model has to be told.
  it("tells the model to keep the preacher's words out of a sentence with a Bible reference", () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).toMatch(/sentence of their own, with no Bible reference/)
  })

  it('tells the model it may have nothing relevant, so it does not force a citation', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).toMatch(/if .*(not|nothing|none)|only if|when .*relevant/i)
  })
})

/**
 * The label is the citation handle for a sermon, and it has to be one string
 * for the whole pipeline: the enum the model is constrained to, the text the
 * grounding block prints, and the set the verifier checks against. Built in
 * one place so those three can never drift apart -- a label the model is told
 * to copy but the verifier does not recognise would drop every source.
 */
describe('sermonSourceLabels', () => {
  it('labels a passage by its sermon and preacher', () => {
    expect(sermonSourceLabels([hit])).toEqual(['Covenant Love by Pastor Ade'])
  })

  it('omits the preacher when the sermon records none', () => {
    expect(sermonSourceLabels([{ ...hit, preacher: null }])).toEqual(['Covenant Love'])
  })

  // Retrieval returns chunks, so one sermon commonly arrives several times.
  // Offering the model the same label twice invites it to cite it twice.
  it('names one sermon once however many of its chunks came back', () => {
    expect(
      sermonSourceLabels([hit, { ...hit, ordinal: 7, content: 'A later passage.' }])
    ).toEqual(['Covenant Love by Pastor Ade'])
  })

  it('keeps two different sermons apart', () => {
    expect(
      sermonSourceLabels([hit, { ...hit, sermonId: 's2', sermonTitle: 'Second Sermon' }])
    ).toEqual(['Covenant Love by Pastor Ade', 'Second Sermon by Pastor Ade'])
  })

  it('returns nothing for no hits, so nothing is citable', () => {
    expect(sermonSourceLabels([])).toEqual([])
  })
})

describe('buildSermonGrounding prints the citable label', () => {
  // The model can only copy a label it has been shown. If the block printed
  // the attribution in some other wording, every sermon_sources entry would
  // fail the verifier's exact match and be dropped.
  it('prints each label exactly as sermonSourceLabels gives it', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).toContain(sermonSourceLabels([hit])[0])
  })

  it('tells the model to list what it used in sermon_sources', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).toMatch(/sermon_sources/)
  })
})
