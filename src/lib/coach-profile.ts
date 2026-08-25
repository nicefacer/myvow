import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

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

  // Derive display names from the account record where we have one.
  const account = await prisma.user.findUnique({
    where: { email },
    select: { firstName: true, lastName: true, avatar: true },
  })

  return prisma.coachUser.create({
    data: {
      email,
      firstName: account?.firstName ?? null,
      lastName: account?.lastName ?? null,
      name:
        account?.firstName && account?.lastName
          ? `${account.firstName} ${account.lastName}`
          : (session.user.name ?? null),
      avatar: account?.avatar ?? null,
    },
  })
}
