import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/**
 * Resolve the signed-in user for a server component, or bounce to the login
 * page for the portal being visited.
 *
 * Middleware already guards these routes; this is the belt-and-braces lookup
 * that also hands the page the database record it needs.
 */
export async function requireUser(loginPath = '/auth/c/login') {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect(loginPath)

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      avatar: true,
    },
  })

  if (!user) redirect(loginPath)

  return user
}
