/**
 * Recording every use of contributed material, and showing it back.
 *
 * "Review how their materials are attributed" is one of the eight things the
 * portal promises, and it is the promise that makes the other seven worth
 * making: a contributor who cannot see how their father's preaching is being
 * credited has handed it over on trust alone.
 *
 * What is recorded: the resource, the passage, the surface, and the exact
 * credit line as rendered. What is NOT recorded, here or anywhere: who was
 * asking. A contributor is entitled to know their work was used and how it was
 * credited. They are not entitled to know that somebody asked the assistant
 * about adultery last Tuesday, and a congregation that could learn it would
 * make the whole platform unsafe to use. The table has no user, subject or
 * conversation column, so the aggregate is not merely withheld -- there is
 * nothing to aggregate from.
 *
 * Recording is best effort and never blocks an answer. A missing attribution
 * row is a gap in a report; a failed answer is a person not helped.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { AttributionSurface } from '@prisma/client'

export interface AttributionInput {
  resourceId: string
  chunkId?: string | null
  denominationId: string
  contributorId: string
  surface: AttributionSurface
  attributedAs: string
}

/**
 * Records one use.
 *
 * Writes nothing when the credit line is empty: a row claiming the material
 * was credited as "" would be worse than no row, because the contributor's
 * report would show a use that looked properly attributed.
 */
export async function recordAttribution(input: AttributionInput): Promise<void> {
  const attributedAs = input.attributedAs.trim()
  if (!attributedAs) return
  try {
    await prisma.resourceAttributionEvent.create({
      data: {
        resourceId: input.resourceId,
        chunkId: input.chunkId ?? null,
        denominationId: input.denominationId,
        contributorId: input.contributorId,
        surface: input.surface,
        attributedAs: attributedAs.slice(0, 300),
      },
    })
  } catch (err) {
    // Deliberately swallowed. See the file comment: a report gap beats a
    // failed answer. Logged without the credit line, which can name a person.
    console.error('[knowledge] attribution not recorded', {
      resourceId: input.resourceId,
      surface: input.surface,
      name: err instanceof Error ? err.name : typeof err,
    })
  }
}

/** Records a batch of uses, one per hit. Used by the answer path. */
export async function recordAttributions(inputs: AttributionInput[]): Promise<void> {
  for (const input of inputs) await recordAttribution(input)
}

export interface AttributionSummary {
  resourceId: string
  title: string
  total: number
  /** Distinct credit lines seen, newest first. More than one means the grant
   *  was changed at some point, which the contributor should be able to see. */
  creditLines: { attributedAs: string; count: number; lastSeenAt: Date }[]
  bySurface: Partial<Record<AttributionSurface, number>>
  lastUsedAt: Date | null
}

/**
 * How one resource has been used.
 *
 * Grouped by the credit line rather than returning a raw log, because the
 * question a contributor is asking is "is it being credited correctly" and a
 * thousand identical rows answer it worse than one row with a count. Where two
 * credit lines appear, that is itself the finding: the grant changed, and the
 * contributor can see what was shown before and after.
 */
export async function resourceAttributionSummary(input: {
  resourceId: string
  /** Enforced by the caller's actor context; passed to scope the query too. */
  contributorId: string
}): Promise<AttributionSummary | null> {
  const resource = await prisma.knowledgeResource.findFirst({
    where: { id: input.resourceId, contributorId: input.contributorId },
    select: { id: true, title: true },
  })
  if (!resource) return null

  const [byLine, bySurface, latest] = await Promise.all([
    prisma.resourceAttributionEvent.groupBy({
      by: ['attributedAs'],
      where: { resourceId: resource.id, contributorId: input.contributorId },
      _count: { _all: true },
      _max: { occurredAt: true },
    }),
    prisma.resourceAttributionEvent.groupBy({
      by: ['surface'],
      where: { resourceId: resource.id, contributorId: input.contributorId },
      _count: { _all: true },
    }),
    prisma.resourceAttributionEvent.findFirst({
      where: { resourceId: resource.id, contributorId: input.contributorId },
      orderBy: { occurredAt: 'desc' },
      select: { occurredAt: true },
    }),
  ])

  const creditLines = byLine
    .map((row) => ({
      attributedAs: row.attributedAs,
      count: row._count._all,
      lastSeenAt: row._max.occurredAt ?? new Date(0),
    }))
    .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())

  const surfaces: Partial<Record<AttributionSurface, number>> = {}
  for (const row of bySurface) surfaces[row.surface] = row._count._all

  return {
    resourceId: resource.id,
    title: resource.title,
    total: creditLines.reduce((sum, line) => sum + line.count, 0),
    creditLines,
    bySurface: surfaces,
    lastUsedAt: latest?.occurredAt ?? null,
  }
}

/** The contributor's whole library, with use counts. For the portal's list. */
export async function contributorAttributionTotals(
  contributorId: string
): Promise<Map<string, { total: number; lastUsedAt: Date | null }>> {
  const rows = await prisma.resourceAttributionEvent.groupBy({
    by: ['resourceId'],
    where: { contributorId },
    _count: { _all: true },
    _max: { occurredAt: true },
  })
  return new Map(
    rows.map((row) => [row.resourceId, { total: row._count._all, lastUsedAt: row._max.occurredAt }])
  )
}
