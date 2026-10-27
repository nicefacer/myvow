import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'

/**
 * Resolve the signed-in user for a server component, or bounce to the login
 * page for the portal being visited.
 *
 * Middleware already guards these routes; this is the belt-and-braces lookup
 * that also hands the page the database record it needs.
 *
 * Name and email are read through the sealed identity record, never off User
 * directly, so this keeps working once the plaintext columns are dropped. It is
 * always the signed-in person's own identity, so a straight read, not a reveal.
 * The email lookup stays on User.email, which the drop deliberately keeps for
 * NextAuth; `where: { email }` is safe here.
 */
export async function requireUser(loginPath = '/auth/c/login') {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect(loginPath)

  const base = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: {
      id: true,
      role: true,
      // Read here so a layout can tell a live account from a suspended one
      // without a second query.
      status: true,
      avatar: true,
    },
  })

  if (!base) redirect(loginPath)

  const identity = await getIdentity(base.id)
  if (!identity) redirect(loginPath)

  return {
    ...base,
    email: identity.email,
    firstName: identity.firstName,
    lastName: identity.lastName,
  }
}
