import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor, mintInviteToken } from '@/lib/church/membership'
import { checkInviteSeat } from '@/lib/church/seats'

const bodySchema = z.object({
  email: z.string().email(),
  role: z.enum(['MEMBER', 'LEADER', 'ADMIN']).default('MEMBER'),
})

/**
 * Invites somebody to a church.
 *
 * The church initiates, but the invited person accepts. Appearing on a
 * congregation's roster is a public-facing affiliation inside their own
 * church, so it should be an act they took -- the row confers nothing until
 * they do.
 */
export async function POST(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please give a valid email address.' }, { status: 400 })
  }

  const invitee = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true },
  })
  if (!invitee) {
    // Deliberate: the invitation needs an account to attach to. Saying so is
    // more useful than a silent pending row nobody can act on.
    return NextResponse.json(
      { error: 'No MyVow account found for that email address. Ask them to sign up first.' },
      { status: 404 }
    )
  }

  const token = mintInviteToken()
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  // The seat check and the write share one transaction so the count the check
  // reads is the count the invite commits against. A re-invitation of someone
  // who already holds a slot passes without consuming a new seat.
  const result = await prisma.$transaction(async (tx) => {
    const seat = await checkInviteSeat(churchId, invitee.id, tx)
    if (!seat.ok) return { seatFull: true as const, usage: seat.usage }

    await tx.churchMembership.upsert({
      where: { churchId_userId: { churchId, userId: invitee.id } },
      create: {
        churchId,
        userId: invitee.id,
        role: parsed.data.role,
        status: 'INVITED',
        invitedByUserId: actor.userId,
        inviteToken: token,
      },
      // Re-inviting a removed or pending member issues a fresh token rather
      // than failing on the unique constraint.
      update: {
        role: parsed.data.role,
        status: 'INVITED',
        invitedByUserId: actor.userId,
        invitedAt: new Date(),
        acceptedAt: null,
        inviteToken: token,
      },
    })
    return { seatFull: false as const }
  })

  if (result.seatFull) {
    return NextResponse.json(
      {
        error: `This church has used all ${result.usage.limit} of its member seats. Remove a member or raise the plan before inviting more.`,
        code: 'SEAT_LIMIT_REACHED',
        seats: { limit: result.usage.limit, active: result.usage.active, invited: result.usage.invited },
      },
      { status: 409 }
    )
  }

  return NextResponse.json({ inviteUrl: `${baseUrl}/church/invite/${token}` }, { status: 201 })
}
