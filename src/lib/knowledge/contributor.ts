/**
 * Registering a contributor, and deciding what one of their people may do.
 *
 * Self-service registration, unlike Church, which platform staff create during
 * a sales conversation. The difference is deliberate: the whole argument for
 * this subsystem is that a preacher in a small congregation, or a librarian
 * with four hundred scanned bulletins, can start on a Tuesday evening without
 * anyone's permission. What staff gate is SUBMISSION, not registration -- so
 * nothing a stranger types reaches the corpus unreviewed, and nobody is turned
 * away at the door either.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import crypto from 'crypto'
import { prisma } from '@/lib/prisma'
import type { ContributorKind, ContributorRole, ContributorStatus } from '@prisma/client'
import {
  CONTRIBUTOR_PRIVACY_NOTICE_VERSION,
  slugify,
} from '@/lib/knowledge/contributor-schema'

/** Single-use invitation token. Cleared on acceptance. */
export function mintInviteToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

/**
 * Who may sign a rights grant, and who may only upload.
 *
 * Three roles rather than two because a congregation's archive is rarely one
 * person's job: the preacher records, the secretary uploads, an elder signs.
 * Giving away rights and taking material back are the owner's acts, and an
 * EDITOR who could do either would make the signature on a grant mean less
 * than the record claims it means.
 */
export function canGrantPermissions(role: ContributorRole): boolean {
  return role === 'OWNER'
}

export function canWithdraw(role: ContributorRole): boolean {
  return role === 'OWNER'
}

export function canUpload(role: ContributorRole): boolean {
  return role === 'OWNER' || role === 'EDITOR'
}

export function canInvite(role: ContributorRole): boolean {
  return role === 'OWNER'
}

/** Only ACTIVE is an affiliation. An unaccepted invitation confers nothing. */
export function confersAccess(status: 'INVITED' | 'ACTIVE' | 'REMOVED'): boolean {
  return status === 'ACTIVE'
}

/**
 * Whether a contributor may submit material at all.
 *
 * PENDING may draft; only VERIFIED may submit. A suspended contributor keeps
 * everything it has and adds nothing, which is what a rights dispute needs:
 * stop the inflow without punishing the material already cleared.
 */
export function canSubmit(status: ContributorStatus): boolean {
  return status === 'VERIFIED'
}

export interface ActorContext {
  contributorId: string
  denominationId: string
  userId: string
  role: ContributorRole
  contributorStatus: ContributorStatus
}

/**
 * Resolves what this signed-in user may do for this contributor.
 *
 * Every contributor route authorises through this rather than trusting
 * anything in the request, so a member of one archive cannot act on another's.
 * Returns null when there is no ACTIVE membership, which includes the case of
 * a user who administers a different contributor entirely.
 */
export async function actorFor(userId: string, contributorId: string): Promise<ActorContext | null> {
  const membership = await prisma.contributorMembership.findUnique({
    where: { contributorId_userId: { contributorId, userId } },
    select: {
      role: true,
      status: true,
      contributor: { select: { id: true, denominationId: true, status: true } },
    },
  })
  if (!membership || !confersAccess(membership.status)) return null
  return {
    contributorId: membership.contributor.id,
    denominationId: membership.contributor.denominationId,
    userId,
    role: membership.role,
    contributorStatus: membership.contributor.status,
  }
}

/** The contributors this user may act for, for the portal's own routing. */
export async function contributorsForUser(userId: string): Promise<
  { contributorId: string; displayName: string; role: ContributorRole; status: ContributorStatus }[]
> {
  const rows = await prisma.contributorMembership.findMany({
    where: { userId, status: 'ACTIVE' },
    orderBy: { invitedAt: 'asc' },
    select: {
      role: true,
      contributor: { select: { id: true, displayName: true, status: true } },
    },
  })
  return rows
    .filter((r) => r.contributor.status !== 'WITHDRAWN')
    .map((r) => ({
      contributorId: r.contributor.id,
      displayName: r.contributor.displayName,
      role: r.role,
      status: r.contributor.status,
    }))
}

export interface RegisterContributorInput {
  denominationId: string
  kind: ContributorKind
  displayName: string
  legalName?: string | null
  contactEmail: string
  website?: string | null
  city?: string | null
  region?: string | null
  country?: string | null
  holdingsDescription?: string | null
  defaultAttributionText?: string | null
  /** The user registering. Becomes the first OWNER. */
  registeredByUserId: string
  /** From the acquisition programme, when the contributor was invited. */
  inviteToken?: string | null
}

export type RegisterResult =
  | { ok: true; contributorId: string; slug: string }
  | { ok: false; reason: 'DUPLICATE_NAME' | 'ALREADY_REGISTERED' }

/**
 * Registers a contributor and makes the registering user its first OWNER.
 *
 * One transaction, because a contributor with no owner is a row nobody can
 * reach: not a draft to finish later, just an orphan in a staff queue. The
 * same reasoning as createSermon writing its attestation in the same
 * transaction as the sermon.
 *
 * An invitation token, when one is supplied and still live, attaches the new
 * contributor to the prospect row it came from and advances that prospect to
 * ONBOARDED -- so the outreach programme can report what it actually produced
 * rather than what it hoped for. A token that is unknown or expired is ignored
 * rather than refused: the registration in front of us is real either way, and
 * failing it over a stale link would turn a bookkeeping miss into a lost
 * contributor.
 */
export async function registerContributor(input: RegisterContributorInput): Promise<RegisterResult> {
  const base = slugify(input.displayName) || 'contributor'

  // Already acting for a contributor of this name in this denomination? Almost
  // always the same person submitting twice, so it is reported rather than
  // creating a second archive nobody meant to make.
  const existing = await prisma.knowledgeContributor.findFirst({
    where: { denominationId: input.denominationId, displayName: input.displayName },
    select: { id: true, memberships: { where: { userId: input.registeredByUserId }, select: { id: true } } },
  })
  if (existing) {
    return { ok: false, reason: existing.memberships.length > 0 ? 'ALREADY_REGISTERED' : 'DUPLICATE_NAME' }
  }

  const slug = await freeSlug(input.denominationId, base)

  const prospect = input.inviteToken
    ? await prisma.acquisitionProspect.findFirst({
        where: {
          inviteToken: input.inviteToken,
          contributorId: null,
          OR: [{ inviteExpiresAt: null }, { inviteExpiresAt: { gt: new Date() } }],
        },
        select: { id: true, denominationId: true },
      })
    : null

  const contributorId = await prisma.$transaction(async (tx) => {
    const contributor = await tx.knowledgeContributor.create({
      data: {
        denominationId: input.denominationId,
        kind: input.kind,
        displayName: input.displayName,
        slug,
        legalName: input.legalName ?? null,
        contactEmail: input.contactEmail,
        website: input.website ?? null,
        city: input.city ?? null,
        region: input.region ?? null,
        country: input.country ?? null,
        holdingsDescription: input.holdingsDescription ?? null,
        defaultAttributionText: input.defaultAttributionText ?? null,
        registeredByUserId: input.registeredByUserId,
        privacyNoticeVersion: CONTRIBUTOR_PRIVACY_NOTICE_VERSION,
        status: 'PENDING',
      },
      select: { id: true },
    })

    await tx.contributorMembership.create({
      data: {
        contributorId: contributor.id,
        userId: input.registeredByUserId,
        role: 'OWNER',
        status: 'ACTIVE',
        acceptedAt: new Date(),
      },
    })

    // Only when the prospect belongs to the same denomination. A token for one
    // fellowship must not mark a prospect in another as onboarded.
    if (prospect && prospect.denominationId === input.denominationId) {
      await tx.acquisitionProspect.update({
        where: { id: prospect.id },
        data: {
          contributorId: contributor.id,
          stage: 'ONBOARDED',
          inviteToken: null,
        },
      })
    }

    return contributor.id
  })

  return { ok: true, contributorId, slug }
}

/** The first free slug of base, base-2, base-3 ... within this denomination. */
async function freeSlug(denominationId: string, base: string): Promise<string> {
  for (let n = 1; n <= 50; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`.slice(0, 100).replace(/-+$/g, '')
    const taken = await prisma.knowledgeContributor.findUnique({
      where: { denominationId_slug: { denominationId, slug: candidate } },
      select: { id: true },
    })
    if (!taken) return candidate
  }
  // Fifty congregations named Central in one fellowship is plausible; a
  // hundred is a bug somewhere else. A random suffix keeps registration
  // working rather than failing the fifty-first person.
  return `${base}-${crypto.randomBytes(3).toString('hex')}`.slice(0, 100)
}

/**
 * Invites somebody to act for a contributor.
 *
 * The token is the whole credential, so it is single-use and random, exactly
 * as a church invitation is. An existing membership is returned rather than
 * duplicated -- re-inviting a colleague who is already on the roster should
 * not create a second row that quietly outranks the first.
 */
export async function inviteMember(input: {
  contributorId: string
  userId: string
  role: ContributorRole
  invitedByUserId: string
}): Promise<{ created: boolean; inviteToken: string | null }> {
  const existing = await prisma.contributorMembership.findUnique({
    where: { contributorId_userId: { contributorId: input.contributorId, userId: input.userId } },
    select: { id: true, status: true, inviteToken: true },
  })
  if (existing && existing.status !== 'REMOVED') {
    return { created: false, inviteToken: existing.inviteToken }
  }

  const inviteToken = mintInviteToken()
  if (existing) {
    await prisma.contributorMembership.update({
      where: { id: existing.id },
      data: {
        role: input.role,
        status: 'INVITED',
        inviteToken,
        invitedByUserId: input.invitedByUserId,
        invitedAt: new Date(),
        acceptedAt: null,
      },
    })
    return { created: true, inviteToken }
  }

  await prisma.contributorMembership.create({
    data: {
      contributorId: input.contributorId,
      userId: input.userId,
      role: input.role,
      status: 'INVITED',
      inviteToken,
      invitedByUserId: input.invitedByUserId,
    },
  })
  return { created: true, inviteToken }
}

/**
 * Accepts an invitation.
 *
 * The token is cleared in the same update that activates the membership, and
 * the update is conditional on the row still being INVITED, so a forwarded or
 * replayed link enrols nobody a second time.
 */
export async function acceptInvite(input: {
  token: string
  userId: string
}): Promise<{ ok: true; contributorId: string } | { ok: false; reason: 'UNKNOWN' | 'NOT_YOURS' }> {
  const membership = await prisma.contributorMembership.findUnique({
    where: { inviteToken: input.token },
    select: { id: true, userId: true, contributorId: true, status: true },
  })
  if (!membership || membership.status !== 'INVITED') return { ok: false, reason: 'UNKNOWN' }
  // The invitation names a user. Accepting someone else's is not acceptance.
  if (membership.userId !== input.userId) return { ok: false, reason: 'NOT_YOURS' }

  const claimed = await prisma.contributorMembership.updateMany({
    where: { id: membership.id, status: 'INVITED' },
    data: { status: 'ACTIVE', acceptedAt: new Date(), inviteToken: null },
  })
  if (claimed.count === 0) return { ok: false, reason: 'UNKNOWN' }
  return { ok: true, contributorId: membership.contributorId }
}
