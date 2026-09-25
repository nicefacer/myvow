import { buildSermonGrounding } from '@/lib/sermons/grounding'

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
