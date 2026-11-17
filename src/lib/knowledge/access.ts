/**
 * What a person may do in a knowledge library.
 *
 * One function, three kinds of owner. A church already has ChurchMembership,
 * with seats and billing attached to it; duplicating that into a second
 * library-membership table would create two truths about who belongs to a
 * church, and they would disagree the first time one was written without the
 * other. So access dispatches on owner kind and reads whichever roster that
 * kind already keeps:
 *
 *   CHURCH      -> ChurchMembership, ACTIVE only
 *   INSTITUTION -> InstitutionMembership, ACTIVE only
 *   INDIVIDUAL  -> the owning user, and nobody else at all
 *
 * This mirrors the existing church authorisation rather than restating it.
 * `canAdminister` in src/lib/church/membership.ts grants administration to
 * ADMIN alone -- a LEADER helps run the congregation but does not control the
 * roster -- and the sermon upload route already refuses anyone who is not an
 * ACTIVE ADMIN. A church LEADER therefore maps to READER here, not to
 * CONTRIBUTOR: mapping it higher would hand a leader the ability to upload,
 * which is a change to who may publish a church's teaching and is not this
 * task's to make. CONTRIBUTOR exists for institution rosters, where a faculty
 * member who is not an administrator genuinely does contribute material.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

/** What a person may do in one library. null means no access of any kind. */
export type LibraryRole = 'ADMIN' | 'CONTRIBUTOR' | 'READER'

/** Ranked, so a caller can ask for "at least this much" in one comparison. */
const RANK: Record<LibraryRole, number> = {
  READER: 1,
  CONTRIBUTOR: 2,
  ADMIN: 3,
}

/** True when `held` is at least `required`. */
export function roleAtLeast(held: LibraryRole | null, required: LibraryRole): boolean {
  if (!held) return false
  return RANK[held] >= RANK[required]
}

/**
 * A church role, expressed as a library role.
 *
 * ADMIN administers. Everyone else reads. See the note at the top of this file
 * for why LEADER is not CONTRIBUTOR.
 */
function libraryRoleForChurchRole(role: 'MEMBER' | 'LEADER' | 'ADMIN'): LibraryRole {
  return role === 'ADMIN' ? 'ADMIN' : 'READER'
}

/**
 * What this user may do in this library, or null.
 *
 * Returns null for an inactive owner whatever the roster says, so deactivating
 * a church or an institution closes its library in one write rather than
 * requiring every membership to be revoked.
 *
 * Takes a userId, not a subjectId. Resolving the pseudonymous token stays at
 * the call site, where `activeChurchIdsForSubject` already does it, so this
 * module never needs to join identity to a clinical key.
 */
export async function libraryRole(ownerId: string, userId: string): Promise<LibraryRole | null> {
  if (!ownerId || !userId) return null

  const owner = await prisma.knowledgeOwner.findUnique({
    where: { id: ownerId },
    select: { kind: true, isActive: true, churchId: true, institutionId: true, userId: true },
  })
  if (!owner || !owner.isActive) return null

  if (owner.kind === 'INDIVIDUAL') {
    // No roster, no sharing, no exceptions: an individual's library is reachable
    // by its owner alone. There is deliberately no path here that grants
    // another user any role at all.
    return owner.userId === userId ? 'ADMIN' : null
  }

  if (owner.kind === 'CHURCH') {
    if (!owner.churchId) return null
    const membership = await prisma.churchMembership.findUnique({
      where: { churchId_userId: { churchId: owner.churchId, userId } },
      select: { role: true, status: true },
    })
    if (!membership || membership.status !== 'ACTIVE') return null
    return libraryRoleForChurchRole(membership.role)
  }

  if (owner.kind === 'INSTITUTION') {
    if (!owner.institutionId) return null
    const membership = await prisma.institutionMembership.findUnique({
      where: { institutionId_userId: { institutionId: owner.institutionId, userId } },
      select: { role: true, status: true },
    })
    if (!membership || membership.status !== 'ACTIVE') return null
    return membership.role
  }

  // An owner kind this function has never heard of gets no access rather than
  // a default. A new kind must be given a rule here deliberately.
  return null
}

/** Raised when a caller lacks the role a library operation needs. */
export class LibraryAccessError extends Error {
  constructor(message = 'You do not have access to this library.') {
    super(message)
    this.name = 'LibraryAccessError'
  }
}

/**
 * Throws unless the user holds at least `required` in this library.
 *
 * Routes catch LibraryAccessError and answer 403. The message names no owner
 * and no role, so a probe cannot learn whether a library exists.
 */
export async function requireLibraryRole(
  ownerId: string,
  userId: string,
  required: LibraryRole
): Promise<LibraryRole> {
  const held = await libraryRole(ownerId, userId)
  if (!roleAtLeast(held, required)) throw new LibraryAccessError()
  return held as LibraryRole
}
