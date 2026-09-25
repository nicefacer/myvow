import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { churchMemberView } from '@/lib/church/member-view'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import { getIdentities } from '@/lib/identity'

/**
 * The roster.
 *
 * Every row goes through churchMemberView, which is a whitelist. Do not select
 * additional fields and return them directly -- the whole point of that
 * function is that widening the roster requires a deliberate change with a
 * failing test attached.
 */
export async function GET(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const membership = await membershipFor(session.user.email, churchId)
  if (!membership || membership.status !== 'ACTIVE' || !canAdminister(membership.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const rows = await prisma.churchMembership.findMany({
    where: { churchId, status: { in: ['INVITED', 'ACTIVE'] } },
    orderBy: [{ status: 'asc' }, { invitedAt: 'desc' }],
    select: {
      id: true,
      role: true,
      status: true,
      acceptedAt: true,
      // Name resolved from the sealed identity record, not a User join, so this
      // survives the plaintext drop. A church is the controller of its own
      // roster, so its admin is an entitled viewer -- a straight resolve.
      userId: true,
    },
  })

  const identities = await getIdentities(rows.map((r) => r.userId))

  const members = rows.map((row) => {
    const identity = identities.get(row.userId)
    return {
      id: row.id,
      ...churchMemberView({
        memberName:
          [identity?.firstName, identity?.lastName].filter(Boolean).join(' ').trim() || 'Member',
        role: row.role,
        status: row.status,
        joinedAt: row.acceptedAt,
      }),
    }
  })

  return NextResponse.json({ members })
}
