/**
 * The supply side of pastoral triage: which approved pastoral coaches exist,
 * and how much of a caseload each is already carrying.
 *
 * What MyVow does NOT know is as important as what it does. The schema holds
 * no presence, no availability, and no per-counselor capacity. A pastor
 * approved months ago and never seen since looks, to the database, exactly
 * like one who signed in this morning with an empty diary. Anything built on
 * this module must therefore describe caseloads, never readiness: routing a
 * person in crisis toward someone the page called "available" who is not
 * there is the failure this module exists to prevent.
 */

/**
 * The platform's caseload guideline for a pastoral coach, in ACTIVE counseling
 * sessions.
 *
 * This is MyVow's rule of thumb, not anything a pastor has told us. Counselor
 * has no capacity column, so there is no per-pastor figure to read; a pastor
 * below the guideline may still be unable to take a case, and one at it may be
 * willing to take another. It is named and exported so the page, its summary
 * and its tests all use the same number, and so the UI can print it rather than
 * hide it behind a colour.
 */
export const PASTORAL_CASELOAD_GUIDELINE = 5

/**
 * Who may open the pastoral supply page.
 *
 * It lives under /admin, and src/middleware.ts admits only ADMIN and
 * SUPER_ADMIN to that tree. Listing STAFF here would be a branch the router
 * never lets anyone reach. STAFF is deliberately not widened in: every other
 * link in the admin sidebar would be a dead end for them, and nothing on this
 * page is an action -- sessions are opened by members through the consent
 * flow, not assigned by staff. If staff routing is ever built, its view
 * belongs in /staff/dashboard, as the review queue does.
 */
export const PASTORAL_SUPPLY_ROLES: readonly string[] = ['ADMIN', 'SUPER_ADMIN']

export interface CaseloadStanding {
  activeSessions: number
  /** Sessions left before the guideline is reached; never negative. */
  headroom: number
  atOrAboveGuideline: boolean
}

export function caseloadStanding(activeSessions: number): CaseloadStanding {
  return {
    activeSessions,
    headroom: Math.max(0, PASTORAL_CASELOAD_GUIDELINE - activeSessions),
    atOrAboveGuideline: activeSessions >= PASTORAL_CASELOAD_GUIDELINE,
  }
}

export interface SupplySummary {
  approvedCoaches: number
  activeSessions: number
  belowGuideline: number
}

export function summarizeSupply(activeSessionCounts: readonly number[]): SupplySummary {
  return {
    approvedCoaches: activeSessionCounts.length,
    activeSessions: activeSessionCounts.reduce((sum, n) => sum + n, 0),
    belowGuideline: activeSessionCounts.filter(
      (n) => !caseloadStanding(n).atOrAboveGuideline
    ).length,
  }
}
