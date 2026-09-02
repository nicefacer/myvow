import type { Role } from '@prisma/client'

/**
 * Role groupings, defined once.
 *
 * MyVow's org model is: one administrative group (staff and admins are the
 * same people wearing the same hat), coaches who deliver counseling, and
 * members who receive it. Ambassadors are VOLUNTEER-role accounts promoting the
 * ministry — a business capacity, not a clinical one.
 *
 * SUPER_ADMIN remains in the Role enum because 36 call sites and a live account
 * depend on it; it is treated as administrative everywhere here, so nothing
 * behaves differently for it.
 */

/** Staff and admins — the administrative group. Never counseling subjects. */
export function isAdministrativeRole(role: Role): boolean {
  return role === 'STAFF' || role === 'ADMIN' || role === 'SUPER_ADMIN'
}

/** Ambassadors: VOLUNTEER accounts promoting the ministry. */
export function isAmbassadorRole(role: Role): boolean {
  return role === 'VOLUNTEER'
}

/** Coaches and therapists delivering counseling. */
export function isProviderRole(role: Role): boolean {
  return role === 'COACH'
}

/**
 * The only roles for whom a clinical case profile is a legitimate record.
 *
 * Everyone else uses the assistant in a professional or business capacity, so a
 * marriage case file opened against their account is an artifact to be removed,
 * not a record to be kept.
 */
export function isCounselingSubjectRole(role: Role): boolean {
  return role === 'MEMBER' || role === 'GUEST'
}
