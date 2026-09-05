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
    escalation.category.toUpperCase() === 'SAFETY'
  ) {
    return true
  }

  return false
}
