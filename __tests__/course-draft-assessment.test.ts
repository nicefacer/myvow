import { buildDraftPayload, type DraftInput } from '@/lib/courses/draft-payload'

const input: DraftInput = {
  courseTitle: 'Building a Biblical Home Blueprint',
  reflections: [
    {
      prompt: 'Describe a moment when someone kept a promise to you.',
      answer: 'My father drove four hours to my graduation after a night shift.',
    },
    {
      prompt: 'Write out one thing you have been avoiding saying.',
      answer: 'I resent how little we talk about money.',
    },
  ],
}

describe('buildDraftPayload', () => {
  it('is deterministic, so the hash proves what the model saw', () => {
    expect(buildDraftPayload(input).inputHash).toBe(buildDraftPayload(input).inputHash)
  })

  it('produces a 64-character hex hash', () => {
    expect(buildDraftPayload(input).inputHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes the hash when an answer changes', () => {
    const other = buildDraftPayload({
      ...input,
      reflections: [input.reflections[0], { ...input.reflections[1], answer: 'different' }],
    })
    expect(other.inputHash).not.toBe(buildDraftPayload(input).inputHash)
  })

  it('carries the prompts and answers the reviewer needs context for', () => {
    const { payload } = buildDraftPayload(input)
    expect(payload).toContain('four hours')
    expect(payload).toContain('avoiding saying')
  })

  // The same boundary the dispute triage keeps: this model reads course
  // reflections and nothing else. It must never be handed counseling content,
  // case profiles or scores.
  it('REGRESSION: the payload key set is exactly the approved list', () => {
    const parsed = JSON.parse(buildDraftPayload(input).payload)
    expect(Object.keys(parsed).sort()).toEqual(['courseTitle', 'reflections'].sort())
  })

  it('REGRESSION: carries no score, so the draft cannot read as a verdict', () => {
    const payload = buildDraftPayload(input).payload.toLowerCase()
    for (const forbidden of ['score', 'passmark', 'bps', 'grade', 'iscorrect']) {
      expect(payload).not.toContain(forbidden)
    }
  })

  it('handles a course with no reflection answers', () => {
    const parsed = JSON.parse(buildDraftPayload({ ...input, reflections: [] }).payload)
    expect(parsed.reflections).toEqual([])
  })
})
