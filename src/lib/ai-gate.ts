import { hasActivePlatformConsent } from '@/lib/consent'

export type GateStatus =
  | { ok: true }
  | { ok: false; status: 401 | 403; code: 'AUTH_REQUIRED' | 'CONSENT_REQUIRED' }

/**
 * The two conditions for reaching the model, in order.
 *
 * Auth first, because consent is keyed on subjectId and an anonymous caller
 * has none. Until this existed, an unauthenticated request reached the model
 * having agreed to nothing, and its safety events were filed under the literal
 * string 'guest' -- one bucket for every different person who ever disclosed
 * anything while signed out, with no foreign key to tell them apart.
 */
export async function chatGateStatus(subjectId: string | null): Promise<GateStatus> {
  if (!subjectId) return { ok: false, status: 401, code: 'AUTH_REQUIRED' }
  if (!(await hasActivePlatformConsent(subjectId)))
    return { ok: false, status: 403, code: 'CONSENT_REQUIRED' }
  return { ok: true }
}
