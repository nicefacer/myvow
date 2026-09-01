import crypto from 'crypto'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

/** Single-use invitation token. Cleared on acceptance. */
export function mintInviteToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

/**
 * Whether a role may manage the roster.
 *
 * A LEADER helps run the congregation but does not control who is on the
 * platform roster or who holds a discount code.
 */
export function canAdminister(role: 'MEMBER' | 'LEADER' | 'ADMIN'): boolean {
  return role === 'ADMIN'
}

/**
 * Whether a membership status is an actual affiliation.
 *
 * An invitation somebody never accepted is not one, and neither is a removed
 * membership. Only ACTIVE confers church-scoped benefits or counts on the
 * roster as a member.
 */
export function confersMembership(status: 'INVITED' | 'ACTIVE' | 'REMOVED'): boolean {
  return status === 'ACTIVE'
}

/**
 * The churches a buyer actually belongs to, for discount scoping.
 *
 * Resolves the pseudonymous subject token to the user, then to their accepted
 * memberships. Invited and removed rows are excluded by the query, so a
 * pending invitation cannot be used to claim a church discount.
 */
export async function activeChurchIdsForSubject(subjectId: string): Promise<string[]> {
  const user = await prisma.user.findFirst({
    where: { subjectId },
    select: { id: true },
  })
  if (!user) return []

  const memberships = await prisma.churchMembership.findMany({
    where: { userId: user.id, status: 'ACTIVE' },
    select: { churchId: true },
  })
  return memberships.map((m) => m.churchId)
}

/**
 * Resolves the signed-in user's membership of one church.
 *
 * Every church route authorises through this rather than trusting anything in
 * the request, so a member of one church cannot act on another's roster.
 */
export async function membershipFor(
  email: string,
  churchId: string
): Promise<{ userId: string; role: 'MEMBER' | 'LEADER' | 'ADMIN'; status: string } | null> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!user) return null

  const membership = await prisma.churchMembership.findUnique({
    where: { churchId_userId: { churchId, userId: user.id } },
    select: { role: true, status: true },
  })
  if (!membership) return null

  return { userId: user.id, role: membership.role, status: membership.status }
}
