/**
 * A church's choice about how wide its members' research reaches.
 *
 * One column, two values, and a distinction worth keeping straight because
 * the two halves of it are separately motivated:
 *
 *   What this church CONTRIBUTES is decided per source, by SourceVisibility.
 *   A congregation publishes a sermon or a lecture deliberately, with a rights
 *   attestation, and that decision is made one work at a time.
 *
 *   What this church's MEMBERS READ is decided here, once, for everybody.
 *   'SHARED' (the default) lets them read every source other organisations
 *   have published for research, which is the point of a comparison engine.
 *   'OWN_ONLY' keeps them inside this congregation's own material.
 *
 * A church can be glad to share its preaching and still want its people
 * hearing its own first, so neither setting implies the other and changing one
 * never changes the other.
 *
 * Reading is what this governs, and only for members. It does not narrow what
 * this church's own elders may cite while curating -- see createHolder in
 * curation.ts, which resolves sources at the church's full scope on purpose.
 */
import { prisma } from '@/lib/prisma'
import {
  parseChurchComparisonScope,
  type ChurchComparisonScope,
} from '@/lib/theology/visibility'

export type { ChurchComparisonScope }

export class ComparisonScopeError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'ComparisonScopeError'
    this.status = status
  }
}

export interface ChurchTheologySettings {
  comparisonScope: ChurchComparisonScope
  /** Sources this church has put into the corpus, by band. */
  contributed: { tenant: number; sharedResearch: number; public: number }
  /** Questions this church has curated, published and draft. */
  questions: { published: number; draft: number }
}

/**
 * The settings screen's view.
 *
 * The contribution counts are shown beside the read setting precisely because
 * the two are easy to confuse: somebody about to set OWN_ONLY should be able
 * to see, on the same screen, that it does not retract what they have already
 * published.
 */
export async function readTheologySettings(churchId: string): Promise<ChurchTheologySettings> {
  const church = await prisma.church.findUnique({
    where: { id: churchId },
    select: { theologyComparisonScope: true },
  })
  if (!church) throw new ComparisonScopeError('That church does not exist.', 404)

  const [tenant, sharedResearch, publicCount, published, draft] = await Promise.all([
    prisma.theologicalSource.count({ where: { churchId, visibility: 'TENANT', withdrawnAt: null } }),
    prisma.theologicalSource.count({
      where: { churchId, visibility: 'SHARED_RESEARCH', withdrawnAt: null },
    }),
    prisma.theologicalSource.count({ where: { churchId, visibility: 'PUBLIC', withdrawnAt: null } }),
    prisma.theologicalQuestion.count({ where: { churchId, status: 'PUBLISHED' } }),
    prisma.theologicalQuestion.count({ where: { churchId, status: 'DRAFT' } }),
  ])

  return {
    comparisonScope: parseChurchComparisonScope(church.theologyComparisonScope),
    contributed: { tenant, sharedResearch, public: publicCount },
    questions: { published, draft },
  }
}

/**
 * Sets how wide this church's members read.
 *
 * Validated here rather than trusted to the CHECK constraint: the constraint
 * is the backstop that keeps a bad row out of the database, and a caller
 * deserves a message naming the two values rather than a Postgres error.
 */
export async function setComparisonScope(
  churchId: string,
  scope: string
): Promise<ChurchComparisonScope> {
  if (scope !== 'SHARED' && scope !== 'OWN_ONLY') {
    throw new ComparisonScopeError('scope must be SHARED or OWN_ONLY.')
  }

  const existing = await prisma.church.findUnique({
    where: { id: churchId },
    select: { id: true },
  })
  if (!existing) throw new ComparisonScopeError('That church does not exist.', 404)

  await prisma.church.update({
    where: { id: churchId },
    data: { theologyComparisonScope: scope },
  })
  return scope
}
