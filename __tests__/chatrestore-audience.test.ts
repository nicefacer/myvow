import { audienceInstructionFor } from '@/lib/ai-prompt-config'

/**
 * Who the assistant is talking to.
 *
 * ChatRestore's system prompt is written for the person whose marriage is in
 * trouble -- it offers them a prayer, sets them an assignment, and asks what
 * they are hoping for. A coach, pastor or counsellor opening the assistant to
 * think through somebody else's marriage got that same prompt, so the answer
 * addressed them as though they were the one in crisis.
 *
 * The capacity they are acting in was already known and already load-bearing:
 * AiContextClass decides whether the exchange may write a case record at all
 * (permitsClinicalArtifacts). It just never reached the prompt. These tests
 * pin that it does, and that PERSONAL_SUPPORT is left exactly as it was.
 */
describe('audienceInstructionFor', () => {
  it('adds nothing for personal support, whose prompt already addresses them', () => {
    expect(audienceInstructionFor('PERSONAL_SUPPORT')).toBe('')
  })

  describe('a provider workbench thread', () => {
    const block = audienceInstructionFor('PROVIDER_WORKBENCH')

    it('says the person typing is asking about someone else', () => {
      expect(block).not.toBe('')
      expect(block).toMatch(/not their own marriage/i)
    })

    // The spec's "questions the preacher can ask the people involved". In a
    // personal-support thread this field is the assistant's own next question;
    // here it has to become something the practitioner can take into a room.
    it('turns the follow-up questions into questions they can ask', () => {
      expect(block).toMatch(/follow_up_questions/)
      expect(block).toMatch(/questions .{0,60}(they|the practitioner) can ask/i)
    })

    // Offering a pastor a prayer for his own marriage because he asked about a
    // couple in his congregation is the exact confusion this fixes.
    it('redirects the prayer and the assignment to the people described', () => {
      expect(block).toMatch(/personalised_prayer/)
      expect(block).toMatch(/practical_assignment/)
    })

    it('keeps the danger rule, pointed at the people being described', () => {
      expect(block).toMatch(/danger|unsafe|safety/i)
    })

    // Structurally enforced already (permitsClinicalArtifacts), but the model
    // should not be writing assessment facts about the practitioner either.
    it('tells it not to treat the practitioner as the subject of a case', () => {
      expect(block).toMatch(/extracted_facts|case record|assessment/i)
    })

    // The practitioner is the one counselling, so this is the section the spec
    // calls "what the preacher should consider".
    it('aims the considerations at the one doing the counselling', () => {
      expect(block).toMatch(/pastoral_considerations/)
    })
  })

  describe('a business operations thread', () => {
    const block = audienceInstructionFor('BUSINESS_OPERATIONS')

    it('says this is not a counselling exchange about the person typing', () => {
      expect(block).not.toBe('')
      expect(block).toMatch(/not their own marriage/i)
    })
  })

  // The two non-personal classes must not quietly inherit the member-facing
  // framing, whichever one a thread is in.
  it('never leaves a non-personal thread without an audience', () => {
    for (const klass of ['PROVIDER_WORKBENCH', 'BUSINESS_OPERATIONS'] as const) {
      expect(audienceInstructionFor(klass).length).toBeGreaterThan(0)
    }
  })
})
