import { practitionerLabels } from '@/lib/chatrestore/section-labels'

/**
 * The headings above a generated answer.
 *
 * audienceInstructionFor fixed what the model writes for a pastor or coach
 * thinking through someone else's marriage: the prayer is for the couple, the
 * assignment is theirs, the follow-up questions are ones the practitioner can
 * ask in a room. The headings did not move with it, so the content was right
 * and the label above it still said "A prayer for you".
 *
 * Only the four headings that name the reader as the subject are here. "Next
 * steps", "What to avoid", "Scripture", "To study further" and "Worth
 * weighing" read correctly whoever is looking at them, and a heading that did
 * not need to change is one more string to keep in step for nothing.
 */
describe('practitionerLabels', () => {
  it('returns nothing for a personal-support thread, leaving each surface its own copy', () => {
    expect(practitionerLabels('PERSONAL_SUPPORT')).toBeNull()
  })

  describe('a provider workbench thread', () => {
    const labels = practitionerLabels('PROVIDER_WORKBENCH')

    it('does not offer the reader a prayer for their own marriage', () => {
      expect(labels).not.toBeNull()
      expect(labels?.prayer).not.toMatch(/for you\b/i)
      expect(labels?.prayer).toMatch(/them|couple/i)
    })

    it('names the assignment as one to give, not one to do', () => {
      expect(labels?.assignment).not.toMatch(/\byour\b/i)
      expect(labels?.assignment).toMatch(/them|couple/i)
    })

    // In a personal thread this heading invites the member to say more. Here
    // the questions are for the practitioner to put to the people involved.
    it('presents the questions as ones the reader can ask', () => {
      expect(labels?.followUps).toMatch(/ask/i)
      expect(labels?.followUps).not.toMatch(/tell me/i)
    })

    it('does not tell the reader to steady themselves', () => {
      expect(labels?.groundingAction).not.toMatch(/breath|breathe/i)
    })
  })

  // Staff drafting a newsletter are not the subject either. The prompt tells
  // the model to leave the prayer empty for them, but a heading that renders
  // at all must not address them as the person in crisis.
  it('also covers a business operations thread', () => {
    const labels = practitionerLabels('BUSINESS_OPERATIONS')
    expect(labels).not.toBeNull()
    expect(labels?.prayer).not.toMatch(/for you\b/i)
  })

  it('gives every heading it claims to cover', () => {
    const labels = practitionerLabels('PROVIDER_WORKBENCH')
    for (const key of ['groundingAction', 'assignment', 'prayer', 'followUps'] as const) {
      expect(labels?.[key]).toBeTruthy()
    }
  })
})
