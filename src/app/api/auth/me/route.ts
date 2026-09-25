import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'

/**
 * Current-user summary used by the login flow to decide where to send someone
 * next: passkey enrolment (first login), passkey step-up, or their dashboard.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const userId = (session.user as any).id

  // Name and email come from the sealed identity record, never off User
  // directly, so this keeps working once the plaintext columns are dropped.
  const [user, identity] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        avatar: true,
        isActive: true,
        isFirstLogin: true,
        emailVerified: true,
        _count: { select: { passkeys: true } },
      },
    }),
    getIdentity(userId),
  ])

  if (!user || !identity) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 })
  }

  const { _count, ...rest } = user

  return NextResponse.json({
    user: {
      ...rest,
      email: identity.email,
      firstName: identity.firstName,
      lastName: identity.lastName,
      hasPasskey: _count.passkeys > 0,
      // Reflected from the JWT so the client knows whether step-up is still due.
      passkeyVerified: Boolean((session.user as any).passkeyVerified),
    },
  })
}
