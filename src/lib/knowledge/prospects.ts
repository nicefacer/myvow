/**
 * The acquisition programme: who we intend to reach, and how far we got.
 *
 * The corpus does not fill itself. Thousands of resources means hundreds of
 * institutions, each needing a named contact, a conversation and a rights
 * grant, and the first version of that work always lives in somebody's
 * spreadsheet -- which is where it stays until that person leaves. So the
 * outreach is tracked in the product: one row per source, a stage, a contact,
 * and an invitation that produces a registration link.
 *
 * The link matters more than it looks. A librarian who has agreed on the phone
 * to contribute a collection should not then have to find the portal, choose a
 * fellowship and describe themselves from scratch; the token lands them in the
 * right place and, when they register, marks their prospect row ONBOARDED so
 * the programme can report what it actually produced rather than what it hoped
 * for.
 *
 * Staff-only, all of it. These rows hold notes written ABOUT a contributor,
 * not for them, and nothing here is ever shown in the portal.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import crypto from 'crypto'
import { prisma } from '@/lib/prisma'
import type { ContributorKind, ProspectStage } from '@prisma/client'

/** An invitation is good for sixty days. Long enough for a slow committee. */
export const INVITE_TTL_DAYS = 60

export interface ProspectInput {
  denominationId: string
  kind: ContributorKind
  name: string
  website?: string | null
  region?: string | null
  contactName?: string | null
  contactEmail?: string | null
  contactRole?: string | null
  notes?: string | null
  ownerUserId?: string | null
}

/**
 * Adds a source to the programme, or updates one already there.
 *
 * Keyed on (denomination, name) rather than an id, because the list is
 * compiled from directories, conference programmes and introductions, and the
 * same congregation turns up twice under the same name. Matching on the name
 * makes a re-import an update instead of a duplicate; anything subtler would
 * silently merge two congregations that genuinely share one.
 */
export async function upsertProspect(input: ProspectInput): Promise<{ id: string; created: boolean }> {
  const name = input.name.trim()
  const existing = await prisma.acquisitionProspect.findFirst({
    where: { denominationId: input.denominationId, name },
    select: { id: true },
  })

  const data = {
    kind: input.kind,
    website: input.website?.trim() || null,
    region: input.region?.trim() || null,
    contactName: input.contactName?.trim() || null,
    contactEmail: input.contactEmail?.trim().toLowerCase() || null,
    contactRole: input.contactRole?.trim() || null,
    notes: input.notes?.trim() || null,
    ownerUserId: input.ownerUserId ?? null,
  }

  if (existing) {
    await prisma.acquisitionProspect.update({ where: { id: existing.id }, data })
    return { id: existing.id, created: false }
  }
  const created = await prisma.acquisitionProspect.create({
    data: { denominationId: input.denominationId, name, ...data },
    select: { id: true },
  })
  return { id: created.id, created: true }
}

/**
 * Moves a prospect along, recording when it was last contacted.
 *
 * ONBOARDED is not settable here: it is set by registerContributor when a
 * contributor actually arrives through the invitation. A stage that could be
 * ticked by hand would turn the programme's only honest number into an
 * optimistic one.
 */
export async function setProspectStage(input: {
  prospectId: string
  stage: Exclude<ProspectStage, 'ONBOARDED'>
  note?: string | null
}): Promise<boolean> {
  const contacted: ProspectStage[] = ['CONTACTED', 'IN_CONVERSATION', 'INVITED']
  const updated = await prisma.acquisitionProspect.updateMany({
    where: { id: input.prospectId },
    data: {
      stage: input.stage,
      ...(contacted.includes(input.stage) ? { lastContactedAt: new Date() } : {}),
      ...(input.note !== undefined ? { notes: input.note?.slice(0, 4000) ?? null } : {}),
    },
  })
  return updated.count > 0
}

export interface Invitation {
  token: string
  /** Where to send them. Relative, so it works on any host. */
  path: string
  expiresAt: Date
}

/**
 * Mints a registration link for a prospect.
 *
 * The token is the whole credential, so it is 32 random bytes and single-use:
 * registerContributor clears it. Re-inviting replaces the token rather than
 * adding one, so a forwarded old link stops working -- which is the behaviour
 * somebody who forwarded it to the wrong person would want.
 */
export async function inviteProspect(input: {
  prospectId: string
  denominationSlug: string
}): Promise<Invitation | null> {
  const token = crypto.randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000)

  const updated = await prisma.acquisitionProspect.updateMany({
    // Not one already onboarded: they have an account, and a fresh invitation
    // would offer them a second archive.
    where: { id: input.prospectId, contributorId: null },
    data: { inviteToken: token, invitedAt: new Date(), inviteExpiresAt: expiresAt, stage: 'INVITED', lastContactedAt: new Date() },
  })
  if (updated.count === 0) return null

  return {
    token,
    path: `/knowledge/${input.denominationSlug}/register?invite=${token}`,
    expiresAt,
  }
}

export interface ProgrammeReport {
  byStage: Record<ProspectStage, number>
  byKind: Partial<Record<ContributorKind, number>>
  total: number
  onboarded: number
  /** Resources actually contributed by onboarded prospects. The real number. */
  resourcesContributed: number
}

/**
 * What the programme has produced.
 *
 * resourcesContributed is the number that matters and the only one that cannot
 * be inflated by activity: a hundred prospects at CONTACTED is a hundred
 * emails sent, which is not a corpus.
 */
export async function programmeReport(denominationId: string): Promise<ProgrammeReport> {
  const [stages, kinds, onboardedRows] = await Promise.all([
    prisma.acquisitionProspect.groupBy({
      by: ['stage'],
      where: { denominationId },
      _count: { _all: true },
    }),
    prisma.acquisitionProspect.groupBy({
      by: ['kind'],
      where: { denominationId },
      _count: { _all: true },
    }),
    prisma.acquisitionProspect.findMany({
      where: { denominationId, contributorId: { not: null } },
      select: { contributorId: true },
    }),
  ])

  const byStage = {
    IDENTIFIED: 0,
    CONTACTED: 0,
    IN_CONVERSATION: 0,
    INVITED: 0,
    ONBOARDED: 0,
    DECLINED: 0,
    UNREACHABLE: 0,
  } as Record<ProspectStage, number>
  for (const row of stages) byStage[row.stage] = row._count._all

  const byKind: Partial<Record<ContributorKind, number>> = {}
  for (const row of kinds) byKind[row.kind] = row._count._all

  const contributorIds = onboardedRows
    .map((r) => r.contributorId)
    .filter((id): id is string => Boolean(id))

  const resourcesContributed =
    contributorIds.length === 0
      ? 0
      : await prisma.knowledgeResource.count({
          where: { contributorId: { in: contributorIds }, status: { not: 'WITHDRAWN' } },
        })

  return {
    byStage,
    byKind,
    total: stages.reduce((sum, row) => sum + row._count._all, 0),
    onboarded: byStage.ONBOARDED,
    resourcesContributed,
  }
}
