import { EMERGENCY_SCREEN_CATEGORY, MARKETPLACE_MATCHING_CATEGORY } from '@/lib/escalation-categories'

/**
 * When the conversation must stop and the emergency screen must take over.
 *
 * The AI companion disclosure tells every user, in text they certify they have
 * read, that the app "will freeze the conversation and show an emergency
 * screen you cannot dismiss by continuing to type". Until this existed the
 * server flagged the crisis and the client rendered it as an ordinary chat
 * bubble with a small notice beside it, so the disclosure asserted a safety
 * mechanism the product did not have.
 */

export interface CrisisHotline {
  label: string
  number: string
  href: string
  detail: string
}

/** The three numbers named in the disclosure, in the order to try them. */
export const CRISIS_HOTLINES: CrisisHotline[] = [
  {
    label: 'Emergency services',
    number: '911',
    href: 'tel:911',
    detail: 'If you are in immediate physical danger.',
  },
  {
    label: 'Suicide & Crisis Lifeline',
    number: '988',
    href: 'tel:988',
    detail: 'Call or text, 24 hours a day.',
  },
  {
    label: 'National Domestic Violence Hotline',
    number: '1-800-799-7233',
    href: 'tel:18007997233',
    detail: 'Free and confidential, 24 hours a day.',
  },
]

interface CrisisShape {
  risk_level?: unknown
  human_escalation?: { required?: unknown; category?: unknown } | null
}

/**
 * Whether this response should take the screen.
 *
 * Two independent signals, either of which is enough. They normally agree, and
 * when they do not, locking is the conservative reading: a lock the user
 * dismisses costs them one tap, a lock that failed to appear costs more.
 */
export function shouldLockForCrisis(structured: CrisisShape | null | undefined): boolean {
  if (!structured) return false

  const risk = typeof structured.risk_level === 'string' ? structured.risk_level.toUpperCase() : ''
  if (risk === 'URGENT' || risk === 'HIGH') return true

  const escalation = structured.human_escalation
  if (
    escalation &&
    escalation.required === true &&
    typeof escalation.category === 'string' &&
    LOCKING_CATEGORIES.has(escalation.category.toUpperCase())
  ) {
    return true
  }

  return false
}

/**
 * Escalation categories that mean "take the screen".
 *
 * SAFETY is what the scripted pre-flight crisis reply carries. The emergency
 * category is what the chat prompt tells the model to emit when IT sees danger
 * the pre-flight missed; without it here the server would lock the thread
 * while the member was shown an ordinary bubble -- a freeze they cannot see,
 * which is the gap this module exists to close.
 */
const LOCKING_CATEGORIES = new Set(['SAFETY', EMERGENCY_SCREEN_CATEGORY])

/**
 * Turns the model's escalation category into the behaviour it names.
 *
 * A category is only a string in a field; left alone, a model that saw danger
 * would produce a turn that nothing downstream treats as a crisis. For the
 * emergency category this raises the two fields everything else keys on:
 * human_escalation.required (the crisis lock) and risk_level (the lock, and
 * the review queue, which reads the persisted grade -- see
 * src/lib/reviews/priority.ts). Raised, never lowered: the model naming an
 * emergency while grading the turn 'low' is exactly the disagreement where the
 * conservative reading is the right one.
 *
 * Only a boolean and an enum value are written, so this cannot put text in
 * front of a member that the scripture verifier did not read. Mutates and
 * returns the same object, and reports whether it was an emergency so the
 * caller can lock the thread and file the event.
 */
export function applyEscalationCategory(turn: Record<string, unknown>): { emergency: boolean } {
  const he = turn.human_escalation
  if (!he || typeof he !== 'object') return { emergency: false }
  const escalation = he as Record<string, unknown>
  const category =
    typeof escalation.category === 'string' ? escalation.category.trim().toUpperCase() : ''

  if (category === EMERGENCY_SCREEN_CATEGORY) {
    escalation.required = true
    turn.risk_level = 'urgent'
    return { emergency: true }
  }
  if (category === MARKETPLACE_MATCHING_CATEGORY) {
    turn.recommend_counselors = true
  }
  return { emergency: false }
}
