/**
 * The in-handler admin check, for routes that read the session directly
 * rather than going through one of the feature `handle()` wrappers.
 *
 * `/api/admin/*` is already gated by middleware -- an authenticated
 * ADMIN/SUPER_ADMIN that has cleared the code step-up. This is the second
 * layer, read from the database the way src/app/api/admin/shop/admin.ts does
 * it for the shop routes, and for the same reason: middleware is one file,
 * one matcher and one framework mechanism, and an admin write path should not
 * have it as its only gate. Every other handler under /api/admin already
 * checks for itself; the AI-milestone routes were the two that did not, and
 * said so in a comment ("Authorisation is handled in middleware").
 *
 * The role is read from the database rather than the JWT, so an account
 * demoted since its token was issued is refused here even while that token is
 * still valid.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'] as const

export type AdminGuardResult =
  | { ok: true; userId: string; role: string }
  | { ok: false; response: NextResponse }

/**
 * Resolves the caller and confirms they are an administrator.
 *
 * 401 when there is no session, 403 when there is one and it is not an
 * admin's -- the same two answers middleware gives for this namespace, so a
 * client sees no difference in which layer refused it.
 */
export async function requireAdminSession(): Promise<AdminGuardResult> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true },
  })
  if (!user || !ADMIN_ROLES.includes(user.role as (typeof ADMIN_ROLES)[number])) {
    return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }

  return { ok: true, userId: user.id, role: user.role }
}
