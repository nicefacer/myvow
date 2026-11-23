/**
 * Who a knowledge library belongs to.
 *
 * A library used to belong to a church, and the tenancy filter was
 * sermon_chunks.churchId. Libraries are opening to institutions and to
 * individuals, so the filter needs one column with one meaning rather than
 * three nullable ones that every call site would have to combine correctly.
 * KnowledgeOwner is that column's referent, and this module is the only place
 * that creates one.
 *
 * The governing property is enforced by the database, not here: the
 * knowledge_owners_one_subject CHECK constraint holds every row to exactly one
 * subject that agrees with its kind. assertSingleSubject below is the friendly
 * guard that fails earlier with a clearer message; the constraint is the one
 * that cannot be bypassed. Both exist deliberately -- a retrieval filter
 * trusts this row, and a row belonging to two tenants at once would make
 * "whose library is this" have two right answers at the point it is a security
 * boundary.
 *
 * Note for anyone rebuilding the migration from the datamodel: the CHECK
 * constraint is raw SQL, invisible to schema.prisma and to
 * `prisma migrate diff`, so it will not be regenerated. It lives in
 * prisma/migrations/20261117120000_knowledge_owner/migration.sql.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export type KnowledgeOwnerKind = 'CHURCH' | 'INSTITUTION' | 'INDIVIDUAL'

/** The three shapes an owner's subject can take, one field each. */
export type OwnerSubject =
  | { kind: 'CHURCH'; churchId: string }
  | { kind: 'INSTITUTION'; institutionId: string }
  | { kind: 'INDIVIDUAL'; userId: string }

export interface OwnerSubjectInput {
  kind: KnowledgeOwnerKind
  churchId?: string | null
  institutionId?: string | null
  userId?: string | null
}

/** The subject field each kind must carry, and no other. */
const SUBJECT_FIELD: Record<KnowledgeOwnerKind, keyof OwnerSubjectInput> = {
  CHURCH: 'churchId',
  INSTITUTION: 'institutionId',
  INDIVIDUAL: 'userId',
}

/**
 * Throws unless the input carries exactly one subject matching its kind.
 *
 * Mirrors knowledge_owners_one_subject. Kept pure -- no database, no clock --
 * so every branch is reachable from a unit test, like src/lib/scripture/books.ts
 * and src/lib/safety/matcher.ts.
 */
export function assertSingleSubject(input: OwnerSubjectInput): void {
  const expected = SUBJECT_FIELD[input.kind]
  if (!expected) {
    throw new Error(`Unknown knowledge owner kind: ${String(input.kind)}`)
  }

  const present = (['churchId', 'institutionId', 'userId'] as const).filter((field) => {
    const value = input[field]
    return typeof value === 'string' && value.trim().length > 0
  })

  if (present.length === 0) {
    throw new Error(`A ${input.kind} knowledge owner needs a ${expected}, but none was given.`)
  }
  if (present.length > 1) {
    throw new Error(
      `A knowledge owner may carry one subject only, but ${present.join(' and ')} were given.`
    )
  }
  if (present[0] !== expected) {
    throw new Error(
      `A ${input.kind} knowledge owner must carry ${expected}, but ${present[0]} was given.`
    )
  }
}

/** The subject field a kind owns, for callers building a query. */
export function subjectFieldFor(kind: KnowledgeOwnerKind): keyof OwnerSubjectInput {
  const field = SUBJECT_FIELD[kind]
  if (!field) throw new Error(`Unknown knowledge owner kind: ${String(kind)}`)
  return field
}

/**
 * Finds or creates the owner row for a subject, and returns its id.
 *
 * Creation is lazy because an individual does not register a library; they
 * acquire one the first time they upload. Two simultaneous first uploads would
 * race, so a unique-violation is treated as "someone else just created it" and
 * the row is re-read rather than retried blindly -- the same shape the escrow
 * and job-claiming code uses.
 */
async function findOrCreateOwner(subject: OwnerSubject, displayName: string, isActive: boolean) {
  assertSingleSubject(subject)
  const where =
    subject.kind === 'CHURCH'
      ? { churchId: subject.churchId }
      : subject.kind === 'INSTITUTION'
        ? { institutionId: subject.institutionId }
        : { userId: subject.userId }

  const existing = await prisma.knowledgeOwner.findUnique({ where, select: { id: true } })
  if (existing) return existing.id

  try {
    const created = await prisma.knowledgeOwner.create({
      data: { ...subject, displayName: displayName.slice(0, 200), isActive },
      select: { id: true },
    })
    return created.id
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const raced = await prisma.knowledgeOwner.findUnique({ where, select: { id: true } })
      if (raced) return raced.id
    }
    throw err
  }
}

/** The owner id for a church, creating it on first use. */
export async function ownerForChurch(churchId: string): Promise<string> {
  const church = await prisma.church.findUnique({
    where: { id: churchId },
    select: { name: true, isActive: true },
  })
  if (!church) throw new Error('No such church.')
  return findOrCreateOwner({ kind: 'CHURCH', churchId }, church.name, church.isActive)
}

/** The owner id for an institution, creating it on first use. */
export async function ownerForInstitution(institutionId: string): Promise<string> {
  const institution = await prisma.institution.findUnique({
    where: { id: institutionId },
    select: { name: true, isActive: true },
  })
  if (!institution) throw new Error('No such institution.')
  return findOrCreateOwner(
    { kind: 'INSTITUTION', institutionId },
    institution.name,
    institution.isActive
  )
}

/**
 * The owner id for an individual, creating it on first use.
 *
 * displayName is taken from the user's own name so an exported or attributed
 * passage reads sensibly. It is a label on their own library, shown to them;
 * it is not published anywhere a stranger reads, and no other user can reach
 * this library at all (see access.ts).
 */
export async function ownerForIndividual(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true },
  })
  if (!user) throw new Error('No such user.')
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || 'My library'
  return findOrCreateOwner({ kind: 'INDIVIDUAL', userId }, name, true)
}

/**
 * What kind of library this is, or null when that cannot be established.
 *
 * Returns null rather than throwing, and rather than guessing a kind. The one
 * caller that needs this is the wording of a prompt, where a wrong answer is
 * worse than a vague one: telling a member "your congregation's preaching"
 * when they have no congregation is a claim about their life, while "your own
 * library" is true of every kind of owner. So an owner that has gone missing,
 * and a database that will not answer, both come back as null and the caller
 * falls back to wording that is correct either way.
 */
export async function ownerKindFor(ownerId: string): Promise<KnowledgeOwnerKind | null> {
  try {
    const row = await prisma.knowledgeOwner.findUnique({
      where: { id: ownerId },
      select: { kind: true },
    })
    return (row?.kind as KnowledgeOwnerKind) ?? null
  } catch (err) {
    console.error('[knowledge] owner kind unavailable; using neutral wording', err)
    return null
  }
}
