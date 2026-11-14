/**
 * Resolving the signed-in reader into a comparison scope.
 *
 * The one place a request turns into "what may you read". Separated from
 * visibility.ts so that file stays pure and exhaustively testable, and
 * separated from the routes so three routes cannot resolve a scope three
 * slightly different ways.
 *
 * Nothing here reads a churchId from a request. Membership is resolved from
 * the session's own email to ACTIVE rows, exactly as the church routes do: a
 * caller who can name a church id is not thereby a member of it.
 */
import { prisma } from '@/lib/prisma'
import {
  parseChurchComparisonScope,
  resolveComparisonScope,
  type ChurchComparisonScope,
  type ComparisonScope,
} from '@/lib/theology/visibility'

export interface ResolvedViewer {
  scope: ComparisonScope
  /** The churches the reader actually belongs to, for the audit row. */
  churchIds: string[]
  /** Pseudonymous subject token, for the audit row. Never a user id. */
  subjectId: string | null
}

/** Signed out: the public corpus and nothing else. */
export function anonymousViewer(): ResolvedViewer {
  return {
    scope: resolveComparisonScope({ signedIn: false, churchIds: [] }),
    churchIds: [],
    subjectId: null,
  }
}

/**
 * The scope for a signed-in reader, by email.
 *
 * An email with no user row resolves to the anonymous scope rather than
 * throwing. A session naming a user who no longer exists is a deleted account
 * mid-request, and the fail-closed answer is the public corpus.
 */
export async function viewerForEmail(email: string): Promise<ResolvedViewer> {
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      subjectId: true,
      churchMemberships: {
        where: { status: 'ACTIVE' },
        select: { churchId: true, church: { select: { theologyComparisonScope: true } } },
      },
    },
  })
  if (!user) return anonymousViewer()

  const churchIds = user.churchMemberships.map((m) => m.churchId)
  const churchScopes: Record<string, ChurchComparisonScope> = {}
  for (const membership of user.churchMemberships) {
    churchScopes[membership.churchId] = parseChurchComparisonScope(
      membership.church?.theologyComparisonScope
    )
  }

  return {
    scope: resolveComparisonScope({ signedIn: true, churchIds, churchScopes }),
    churchIds,
    subjectId: user.subjectId ?? null,
  }
}
