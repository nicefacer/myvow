import { EMERGENCY_SCREEN_CATEGORY } from '@/lib/escalation-categories'
import { handoffSchema } from '@/lib/covenant-response-schema'

/**
 * Whether ChatRestore may show a member the counselor offer.
 *
 * The owner's rule (2026-11-06): ChatRestore never sends anyone to a coach
 * they did not ask for, and before it leads anyone to one it must know that
 * they want it, what kind of person fits, what they can afford, who they would
 * prefer, and that this is not an emergency. Rule 6 of the system prompt asks
 * the model for exactly that -- this is the half that does not depend on the
 * model listening.
 *
 * Three things upstream of this raise recommend_counselors on their own: the
 * model, applyEscalationCategory on a marketplace category, and
 * withPredictiveEscalation on a distress signal. All three are kept as they
 * are, because what they tell staff (human_escalation) is still true. This
 * runs last and decides only what the member is shown.
 *
 * The crisis path is not a handoff. An emergency category is left exactly as
 * it is: the emergency screen must never wait on a consent question.
 */

export type HandoffGap = 'not_requested' | 'kind' | 'budget' | 'gender_preference' | 'emergency' | 'no_doctors_yet'

export interface HandoffReadiness {
  ready: boolean
  /** What is still missing, in the order the prompt asks for it. */
  missing: HandoffGap[]
}

export function handoffReadiness(handoff: unknown): HandoffReadiness {
  const parsed = handoffSchema.safeParse(handoff)
  if (!parsed.success) return { ready: false, missing: ['not_requested'] }

  const h = parsed.data
  const missing: HandoffGap[] = []
  if (!h.member_requested) missing.push('not_requested')
  if (!h.kind) missing.push('kind')
  if (!h.budget || !h.budget.trim()) missing.push('budget')
  if (!h.gender_preference) missing.push('gender_preference')
  if (h.emergency) missing.push('emergency')
  // Nobody on the marketplace can take this yet; see the doctors-marketplace
  // card on /admin/to-do-next. An offer that leads to a pastor when someone
  // needs a psychiatrist is worse than no offer.
  if (h.kind === 'medical_doctor') missing.push('no_doctors_yet')

  return { ready: missing.length === 0, missing }
}

function isEmergency(turn: Record<string, unknown>): boolean {
  const he = turn.human_escalation
  if (!he || typeof he !== 'object') return false
  const category = (he as Record<string, unknown>).category
  return typeof category === 'string' && category.trim().toUpperCase() === EMERGENCY_SCREEN_CATEGORY
}

/**
 * Lowers recommend_counselors unless every handoff condition is met.
 *
 * Mutates and returns the turn, matching applyEscalationCategory beside it.
 * It only ever sets a boolean to false, so it cannot put text in front of a
 * member that the scripture verifier did not read.
 */
export function gateCounselorOffer<T extends Record<string, unknown>>(turn: T): T {
  if (turn.recommend_counselors !== true) return turn
  if (isEmergency(turn)) return turn
  if (!handoffReadiness(turn.handoff).ready) {
    ;(turn as Record<string, unknown>).recommend_counselors = false
  }
  return turn
}
