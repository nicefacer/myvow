import { gateCounselorOffer, handoffReadiness } from '@/lib/chatrestore/handoff'
import { EMERGENCY_SCREEN_CATEGORY, MARKETPLACE_MATCHING_CATEGORY } from '@/lib/escalation-categories'

/**
 * ChatRestore must never lead a member to a coach they did not ask for, and
 * must know five things before it leads anyone to one. These tests are the
 * owner's rule written as cases.
 */
const READY = {
  member_requested: true,
  kind: 'pastor',
  budget: 'about $50 a session',
  gender_preference: 'woman',
  emergency: false,
}

function turn(overrides: Record<string, unknown> = {}) {
  return {
    recommend_counselors: true,
    human_escalation: { required: true, category: MARKETPLACE_MATCHING_CATEGORY, reason: 'deadlock' },
    handoff: { ...READY },
    ...overrides,
  }
}

describe('handoffReadiness', () => {
  it('is ready only when all five facts are known', () => {
    expect(handoffReadiness(READY)).toEqual({ ready: true, missing: [] })
  })

  it('names every gap', () => {
    const r = handoffReadiness({
      member_requested: false,
      kind: null,
      budget: '  ',
      gender_preference: null,
      emergency: true,
    })
    expect(r.ready).toBe(false)
    expect(r.missing).toEqual(['not_requested', 'kind', 'budget', 'gender_preference', 'emergency'])
  })

  it('treats a missing or malformed handoff as not requested', () => {
    expect(handoffReadiness(undefined)).toEqual({ ready: false, missing: ['not_requested'] })
    expect(handoffReadiness({ member_requested: 'yes' })).toEqual({ ready: false, missing: ['not_requested'] })
  })

  it('never offers the marketplace to someone who needs a doctor', () => {
    expect(handoffReadiness({ ...READY, kind: 'medical_doctor' }).missing).toEqual(['no_doctors_yet'])
  })
})

describe('gateCounselorOffer', () => {
  it('keeps the offer when the member asked and everything is known', () => {
    expect(gateCounselorOffer(turn()).recommend_counselors).toBe(true)
  })

  // The case the rule exists for: predictive escalation and the old rule 6
  // both raised the offer on distress alone.
  it('lowers an offer the member never asked for', () => {
    const t = gateCounselorOffer(turn({ handoff: { ...READY, member_requested: false } }))
    expect(t.recommend_counselors).toBe(false)
  })

  it('lowers an offer when the budget is still unknown', () => {
    expect(gateCounselorOffer(turn({ handoff: { ...READY, budget: null } })).recommend_counselors).toBe(false)
  })

  it('lowers an offer that came with no handoff object at all', () => {
    expect(gateCounselorOffer(turn({ handoff: undefined })).recommend_counselors).toBe(false)
  })

  // Staff still need to know about the distress signal. Only what the member
  // is shown changes.
  it('leaves the staff escalation alone', () => {
    const t = gateCounselorOffer(turn({ handoff: undefined }))
    expect(t.human_escalation).toEqual({ required: true, category: MARKETPLACE_MATCHING_CATEGORY, reason: 'deadlock' })
  })

  it('never touches the emergency path', () => {
    const t = gateCounselorOffer(
      turn({
        handoff: undefined,
        human_escalation: { required: true, category: EMERGENCY_SCREEN_CATEGORY, reason: 'danger' },
      })
    )
    expect(t.recommend_counselors).toBe(true)
  })

  it('does nothing to a turn with no offer', () => {
    const t = { recommend_counselors: false, handoff: undefined }
    expect(gateCounselorOffer(t)).toEqual({ recommend_counselors: false, handoff: undefined })
  })
})
