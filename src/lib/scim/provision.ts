/**
 * Turning SCIM operations into MyVow roster changes, seat limits included.
 *
 * A SCIM "user" in this system is a ChurchMembership -- one person in one
 * church -- because provisioning is scoped to the church its token belongs to.
 * The SCIM resource id is the membership id, so the same MyVow account can be
 * provisioned into several churches without the IdPs colliding.
 *
 * Provisioning an active user consumes a seat, so it goes through the same cap
 * the invite/accept flow does: the church row is locked, the active count is
 * read, and the write happens in one transaction, so an IdP cannot provision a
 * congregation past its plan by racing. Deprovisioning frees the seat.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { seatUsage } from '@/lib/church/seats'
import { getIdentity, getIdentities, sealIdentity } from '@/lib/identity'
import type { ScimUserView } from './schema'

/** A blank name, for the window before a member's identity has been sealed. */
const NO_NAME = { firstName: '', lastName: '' }

export interface ScimUserInput {
  email: string
  firstName: string
  lastName: string
  active: boolean
}

type MembershipRow = {
  id: string
  status: string
  invitedAt: Date
  acceptedAt: Date | null
  user: { id: string; email: string }
}

// Names are not joined off User -- they live in the sealed identity record and
// are resolved in application code (see toView's `name` argument), so this
// survives the plaintext drop. `email` stays on User (the drop keeps it for
// NextAuth) and is the SCIM userName, so it is still selected here.
const MEMBERSHIP_SELECT = {
  id: true,
  status: true,
  invitedAt: true,
  acceptedAt: true,
  user: { select: { id: true, email: true } },
} satisfies Prisma.ChurchMembershipSelect

function toView(row: MembershipRow, name: { firstName: string; lastName: string }): ScimUserView {
  return {
    membershipId: row.id,
    email: row.user.email,
    firstName: name.firstName,
    lastName: name.lastName,
    active: row.status === 'ACTIVE',
    // ChurchMembership has no created/updated columns; invitedAt is when the
    // row began and acceptedAt is its last meaningful change.
    createdAt: row.invitedAt,
    updatedAt: row.acceptedAt ?? row.invitedAt,
  }
}

/** One membership in a church by its SCIM id (the membership id), or null. */
export async function findByMembershipId(
  churchId: string,
  membershipId: string
): Promise<ScimUserView | null> {
  const row = await prisma.churchMembership.findFirst({
    where: { id: membershipId, churchId },
    select: MEMBERSHIP_SELECT,
  })
  if (!row) return null
  const identity = await getIdentity(row.user.id)
  return toView(row, identity ?? NO_NAME)
}

/** One membership in a church by the member's email (SCIM userName), or null. */
export async function findByUserName(
  churchId: string,
  email: string
): Promise<ScimUserView | null> {
  const row = await prisma.churchMembership.findFirst({
    where: { churchId, user: { email: { equals: email, mode: 'insensitive' } } },
    select: MEMBERSHIP_SELECT,
  })
  if (!row) return null
  const identity = await getIdentity(row.user.id)
  return toView(row, identity ?? NO_NAME)
}

/** A page of a church's memberships as SCIM views, plus the total. */
export async function listMemberships(
  churchId: string,
  startIndex: number,
  count: number
): Promise<{ views: ScimUserView[]; total: number }> {
  const [rows, total] = await Promise.all([
    prisma.churchMembership.findMany({
      where: { churchId },
      orderBy: { invitedAt: 'asc' },
      skip: Math.max(0, startIndex - 1),
      take: Math.max(0, count),
      select: MEMBERSHIP_SELECT,
    }),
    prisma.churchMembership.count({ where: { churchId } }),
  ])
  const identities = await getIdentities(rows.map((r) => r.user.id))
  const views = rows.map((row) => toView(row, identities.get(row.user.id) ?? NO_NAME))
  return { views, total }
}

export type ProvisionResult =
  | { ok: true; view: ScimUserView; created: boolean }
  | { ok: false; reason: 'conflict' | 'seat_limit' }

/**
 * Provisions (or re-activates) a member of a church from SCIM.
 *
 * Finds or creates the MyVow account by email, then makes it an ACTIVE member
 * of this church. An account that is already an ACTIVE member is a conflict --
 * the IdP should have found it with a filtered GET first. Activating a new or
 * previously-removed membership consumes a seat, checked under the church row
 * lock so the cap holds under concurrency.
 */
export async function provisionActiveMember(
  churchId: string,
  input: ScimUserInput
): Promise<ProvisionResult> {
  const outcome = await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { email: input.email },
      update: {},
      create: {
        email: input.email,
        firstName: input.firstName || 'Member',
        lastName: input.lastName || '',
        // Public pen name, kept apart from the sealed name (see register route).
        displayName: `${input.firstName || 'Member'} ${input.lastName || ''}`.trim() || null,
      },
      select: { id: true },
    })

    const existing = await tx.churchMembership.findUnique({
      where: { churchId_userId: { churchId, userId: user.id } },
      select: { id: true, status: true },
    })
    if (existing?.status === 'ACTIVE') {
      return { ok: false as const, reason: 'conflict' as const }
    }

    if (input.active) {
      // Consuming a seat: lock the church row, then count, so two provisions of
      // the last seat cannot both succeed.
      await tx.$executeRawUnsafe('SELECT 1 FROM churches WHERE id = $1::uuid FOR UPDATE', churchId)
      const usage = await seatUsage(churchId, tx)
      if (usage.remaining <= 0) return { ok: false as const, reason: 'seat_limit' as const }
    }

    const status = input.active ? 'ACTIVE' : 'REMOVED'
    const row = existing
      ? await tx.churchMembership.update({
          where: { id: existing.id },
          data: { status, acceptedAt: input.active ? new Date() : null, inviteToken: null },
          select: MEMBERSHIP_SELECT,
        })
      : await tx.churchMembership.create({
          data: {
            churchId,
            userId: user.id,
            status,
            acceptedAt: input.active ? new Date() : null,
          },
          select: MEMBERSHIP_SELECT,
        })

    // Resolved on the transaction client, so the name reflects the row just
    // written. During the dual-read window getIdentity falls back to the
    // plaintext the upsert set; once sealed it comes from users_phi.
    const identity = await getIdentity(user.id, tx)
    return {
      ok: true as const,
      userId: user.id,
      identity,
      view: toView(row, identity ?? NO_NAME),
      created: !existing,
    }
  })

  if (!outcome.ok) return outcome

  // Seal the identity outside the transaction (sealIdentity writes on the
  // singleton). Only when it is not already sealed, so a name is never
  // overwritten -- this closes the window where a SCIM-provisioned account
  // lives only in the plaintext columns being retired, without depending on the
  // pre-drop backfill to catch it.
  if (outcome.identity && !outcome.identity.sealed) {
    await sealIdentity({
      userId: outcome.userId,
      firstName: outcome.identity.firstName,
      lastName: outcome.identity.lastName,
      email: outcome.identity.email,
      phone: outcome.identity.phone,
    })
  }

  return { ok: true as const, view: outcome.view, created: outcome.created }
}

export type SetActiveResult =
  | { ok: true; view: ScimUserView }
  | { ok: false; reason: 'not_found' | 'seat_limit' }

/**
 * Sets a membership active or inactive (SCIM PATCH/PUT active, and DELETE ->
 * inactive).
 *
 * Deactivating frees a seat immediately. Re-activating consumes one and is
 * seat-checked under the lock, so an IdP cannot re-enable more people than the
 * plan allows.
 */
export async function setMembershipActive(
  churchId: string,
  membershipId: string,
  active: boolean
): Promise<SetActiveResult> {
  return prisma.$transaction(async (tx) => {
    const membership = await tx.churchMembership.findFirst({
      where: { id: membershipId, churchId },
      select: { id: true, status: true },
    })
    if (!membership) return { ok: false as const, reason: 'not_found' as const }

    if (active && membership.status !== 'ACTIVE') {
      await tx.$executeRawUnsafe('SELECT 1 FROM churches WHERE id = $1::uuid FOR UPDATE', churchId)
      const usage = await seatUsage(churchId, tx)
      if (usage.remaining <= 0) return { ok: false as const, reason: 'seat_limit' as const }
    }

    const row = await tx.churchMembership.update({
      where: { id: membership.id },
      data: {
        status: active ? 'ACTIVE' : 'REMOVED',
        acceptedAt: active ? new Date() : null,
        inviteToken: null,
      },
      select: MEMBERSHIP_SELECT,
    })
    const identity = await getIdentity(row.user.id, tx)
    return { ok: true as const, view: toView(row, identity ?? NO_NAME) }
  })
}

/** Best-effort name update for a provisioned member. Missing membership -> null. */
export async function updateMemberNames(
  churchId: string,
  membershipId: string,
  names: { firstName?: string; lastName?: string }
): Promise<ScimUserView | null> {
  const membership = await prisma.churchMembership.findFirst({
    where: { id: membershipId, churchId },
    select: { id: true, userId: true },
  })
  if (!membership) return null

  const data: { firstName?: string; lastName?: string } = {}
  if (names.firstName !== undefined) data.firstName = names.firstName
  if (names.lastName !== undefined) data.lastName = names.lastName
  if (Object.keys(data).length > 0) {
    await prisma.user.update({ where: { id: membership.userId }, data })
  }
  return findByMembershipId(churchId, membershipId)
}
