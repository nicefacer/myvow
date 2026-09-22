import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { acceptWithinSeatLimit } from '@/lib/church/seats'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Accepting consumes a seat, so the count and the status change happen in one
  // transaction (in acceptWithinSeatLimit): two people accepting the last seat
  // cannot both succeed.
  const result = await acceptWithinSeatLimit(token, user.id)

  if (!result.ok) {
    if (result.reason === 'seat_limit') {
      return NextResponse.json(
        {
          error:
            'This church has reached its member limit, so the invitation cannot be accepted right now. Please ask a church administrator.',
          code: 'SEAT_LIMIT_REACHED',
        },
        { status: 409 }
      )
    }
    // One message for an unknown, used, or mis-addressed token, so a forwarded
    // link reveals nothing about which invitations exist.
    return NextResponse.json({ error: 'That invitation is no longer valid.' }, { status: 409 })
  }

  return NextResponse.json({ churchId: result.churchId })
}
