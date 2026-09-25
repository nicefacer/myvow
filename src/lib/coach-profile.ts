import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'

/**
 * Coach-subsystem profile resolution.
 *
 * Authentication is owned entirely by NextAuth (/auth/o/login). `CoachUser` is
 * no longer an identity — it is the profile record that carries journey
 * progress, XP, streaks, mood logs and forum authorship for the coach
 * experience, keyed by the signed-in user's email.
 *
 * Provisioning it on first access means a coach who signs in through the
 * single login never lands on a dead end because no profile row existed yet.
 */
export async function requireCoachProfile(loginPath = '/auth/o/login') {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect(loginPath)

  const email = session.user.email
  const existing = await prisma.coachUser.findUnique({ where: { email } })
  if (existing) return existing

  // Derive display names from the account record where we have one. The name
  // comes from the sealed identity (never off User directly, so this survives
  // the plaintext drop); the avatar is a non-PHI column and stays on User.
  const account = await prisma.user.findUnique({
    where: { email },
    select: { id: true, avatar: true },
  })
  const identity = account ? await getIdentity(account.id) : null
  const fullName = identity ? `${identity.firstName} ${identity.lastName}`.trim() : ''

  return prisma.coachUser.create({
    data: {
      email,
      firstName: identity?.firstName ?? null,
      lastName: identity?.lastName ?? null,
      name: fullName || (session.user.name ?? null),
      avatar: account?.avatar ?? null,
    },
  })
}

/**
 * The signed-in user's coach profile for an API route, or null.
 *
 * The route-side counterpart of requireCoachProfile: no redirect, because an
 * API caller needs a status code, and no provisioning, because a POST is not
 * the place to create a profile the caller never opened. The coach pages
 * provision it on first visit, so a real user reaching these routes from the
 * UI always has one.
 *
 * Exists so the coach routes stop falling back to the literal id
 * 'dummy-user-id' when there is no session: the identity comes from the
 * session and nowhere else, never from a literal or the request body.
 */
export async function sessionCoachUser(): Promise<{ id: string } | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  return prisma.coachUser.findUnique({ where: { email }, select: { id: true } })
}
