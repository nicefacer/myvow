import { prisma } from '@/lib/prisma'
import { adminPageByKey } from '@/lib/admin-pages/registry'

/**
 * Who holds which admin page, and the only code that changes it.
 *
 * Revoking deletes the grant row, so nothing on admin_page_grants can say a
 * revocation ever happened: the event row written beside it is the only trace.
 * That is why setGrantedPages is one transaction of fixed operations rather
 * than a callback. If the event could fail on its own, a revocation could
 * commit and leave no record anywhere, which is exactly what the append-only
 * event table exists to prevent. The reverse matters too -- an event for a
 * grant that never landed would claim access that was never given.
 *
 * Nothing here decides whether a grant is *honoured*. This is storage; the
 * guards that read grantedPageKeys decide what it opens.
 */

/**
 * A refusal setGrantedPages makes on purpose, as opposed to a fault.
 *
 * Callers match on `code`, never on the message. The message is a sentence for a
 * person to read and gets reworded; a caller that matched on its first words
 * would turn every such rewording into a 500.
 *
 * - NOT_ASSIGNABLE: a key the registry does not list. The caller's mistake.
 * - HELD_SET_CHANGED: the person's grants are not what the caller decided
 *   against. Nothing was written; the caller should read again and re-decide.
 */
export type GrantsErrorCode = 'NOT_ASSIGNABLE' | 'HELD_SET_CHANGED'

export class GrantsError extends Error {
  constructor(
    readonly code: GrantsErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'GrantsError'
  }
}

/**
 * Page keys the person holds, sorted so the same set always reads the same way.
 *
 * Keys are returned as stored, not filtered against the registry: a key the
 * registry has since dropped is left standing and simply stops matching a page,
 * which is the safe direction to fail in.
 */
export async function grantedPageKeys(userId: string): Promise<string[]> {
  const rows = await prisma.adminPageGrant.findMany({
    where: { userId },
    select: { pageKey: true },
    orderBy: { pageKey: 'asc' },
  })
  return rows.map((r) => r.pageKey)
}

/**
 * Make the person's grants exactly `pageKeys`, and say what changed.
 *
 * The set is a replacement, not an addition: whatever is held and not listed is
 * revoked. An unchanged set writes nothing -- no grant and no event -- so the
 * history records changes of access, not saves of a form.
 *
 * Two admins changing the same person at once can both read the same starting
 * state. The loser then trips the unique index on a create, and the whole
 * transaction rolls back, so the race fails loudly rather than doubling a grant.
 * A revoke that loses its race can find the row already gone and still write
 * its event; the log then shows two revocations of one grant, which overstates
 * what happened but never hides it.
 *
 * A caller that decides whether a grant is allowed -- the route does, from the
 * person's role, status and the page -- passes the set it decided against as
 * `expectedHeld`. This function reads what is held for itself, so without it the
 * decision and the write hang off two reads with nothing between them: an admin
 * who revokes a stale grant in the gap turns a key the caller treated as
 * already held into a brand new grant that no check saw. When the two reads
 * differ nothing is written and HELD_SET_CHANGED says so, which also stops the
 * unique-index race above from being the only thing that notices.
 */
export async function setGrantedPages(input: {
  userId: string
  pageKeys: string[]
  actorId: string
  expectedHeld?: string[]
}): Promise<{ granted: string[]; revoked: string[] }> {
  const { userId, actorId } = input
  const wanted = [...new Set(input.pageKeys)]

  // Before anything is read or opened: one bad key refuses the whole set, so a
  // caller never gets half of what it asked for.
  const unknown = wanted.filter((key) => !adminPageByKey(key))
  if (unknown.length > 0) {
    throw new GrantsError('NOT_ASSIGNABLE', `Not assignable: ${unknown.join(', ')} is not an admin page that can be granted`)
  }

  const held = await grantedPageKeys(userId)
  if (input.expectedHeld) {
    // As sets, not element by element: the database orders by its own collation,
    // which need not agree with JavaScript's on keys containing hyphens.
    const expected = new Set(input.expectedHeld)
    if (expected.size !== held.length || held.some((key) => !expected.has(key))) {
      throw new GrantsError('HELD_SET_CHANGED', "This person's pages changed while the request was being handled")
    }
  }
  const granted = wanted.filter((key) => !held.includes(key)).sort()
  const revoked = held.filter((key) => !wanted.includes(key)).sort()

  if (granted.length === 0 && revoked.length === 0) return { granted, revoked }

  await prisma.$transaction([
    ...granted.map((pageKey) =>
      prisma.adminPageGrant.create({ data: { userId, pageKey, grantedById: actorId } })
    ),
    ...(revoked.length > 0
      ? [prisma.adminPageGrant.deleteMany({ where: { userId, pageKey: { in: revoked } } })]
      : []),
    ...granted.map((pageKey) =>
      prisma.adminPageGrantEvent.create({ data: { action: 'GRANTED', userId, pageKey, actorId } })
    ),
    ...revoked.map((pageKey) =>
      prisma.adminPageGrantEvent.create({ data: { action: 'REVOKED', userId, pageKey, actorId } })
    ),
  ])

  return { granted, revoked }
}
