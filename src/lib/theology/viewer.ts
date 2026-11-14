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
 * The scope for a set of churches a reader already belongs to.
 *
 * For callers that resolved membership some other way -- the chat turn knows
 * the member by their pseudonymous subject token, not by email, and has
 * already resolved their ACTIVE churches. The church ids must come from such a
 * resolution and never from a request: this function trusts what it is given,
 * which is why it is not exported to anything that takes user input.
 */
export async function scopeForChurchIds(churchIds: string[]): Promise<ComparisonScope> {
  const ids = Array.from(new Set(churchIds.filter((id) => id.length > 0)))
  if (ids.length === 0) {
    return resolveComparisonScope({ signedIn: true, churchIds: [] })
  }

  const churches = await prisma.church.findMany({
    where: { id: { in: ids } },
    select: { id: true, theologyComparisonScope: true },
  })

  const churchScopes: Record<string, ChurchComparisonScope> = {}
  for (const church of churches) {
    churchScopes[church.id] = parseChurchComparisonScope(church.theologyComparisonScope)
  }

  return resolveComparisonScope({ signedIn: true, churchIds: ids, churchScopes })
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
