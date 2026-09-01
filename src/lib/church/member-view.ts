/**
 * What a church may see about one of its members.
 *
 * This is the governing property of church tenancy: a church administrator
 * sees a roster and nothing else. No counseling activity, no AI usage, no
 * journal, no crisis flags, no course progress.
 *
 * It is a whitelist rather than a set of omissions, and it is pinned by a
 * regression test, because the request that erodes it will sound entirely
 * reasonable -- a pastor asking which of their couples are struggling, meaning
 * only to help. The answer has to be structurally no rather than a policy
 * someone can relax under pressure.
 */
export const CHURCH_MEMBER_VIEW_FIELDS = ['memberName', 'role', 'status', 'joinedAt'] as const

export interface ChurchMemberSource {
  memberName: string
  role: 'MEMBER' | 'LEADER' | 'ADMIN'
  status: 'INVITED' | 'ACTIVE' | 'REMOVED'
  /** Null until the invitation is accepted. */
  joinedAt: Date | null
}

/**
 * Projects a membership row onto the roster view.
 *
 * Takes a widened type on purpose: callers pass whole Prisma rows, and this
 * function is the place that guarantees nothing extra escapes. Adding a field
 * here is a deliberate act with a failing test attached.
 */
export function churchMemberView(
  source: ChurchMemberSource & Record<string, unknown>
): Record<string, unknown> {
  return {
    memberName: source.memberName,
    role: source.role,
    status: source.status,
    // Date only. A precise timestamp of when somebody joined their church is
    // more than a roster needs.
    joinedAt: source.joinedAt ? source.joinedAt.toISOString().slice(0, 10) : null,
  }
}
