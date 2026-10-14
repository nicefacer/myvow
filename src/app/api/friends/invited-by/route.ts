import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { invitedBy } from '@/lib/friends/referral-onboarding'

/**
 * Slice 14 Task 1: "who invited me" -- the caller's own referral attribution,
 * public inviter name only (never email/PHI). Null when the caller did not
 * sign up via a referral link.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  return NextResponse.json({ invitedBy: await invitedBy(user.id) })
}
