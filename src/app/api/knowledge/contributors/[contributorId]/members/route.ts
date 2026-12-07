import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { canInvite, inviteMember } from '@/lib/knowledge/contributor'
import { requireActor, forbidden, serverError } from '@/lib/knowledge/http'

/**
 * The people who may act for a contributor.
 *
 * A congregation's archive is rarely one person's job -- the preacher records,
 * the secretary uploads, an elder signs the rights grant -- so this is a
 * roster, and the role says which of those three things each person may do.
 *
 * Invitations are by email address of an existing MyVow account, not by
 * creating one. An invitation that minted an account would let anybody add a
 * named person to a roster that signs rights grants, and the signature on a
 * grant is the whole point of the record.
 *
 * No email is sent from here. The token is returned to the inviter to pass on
 * themselves, which is the same shape as the church roster's invitations and
 * avoids this route becoming a way to send mail to an arbitrary address.
 */
const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(['OWNER', 'EDITOR', 'VIEWER']),
})

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ contributorId: string }> }
) {
  const { contributorId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error

  try {
    const rows = await prisma.contributorMembership.findMany({
      where: { contributorId, status: { in: ['INVITED', 'ACTIVE'] } },
      orderBy: [{ status: 'asc' }, { invitedAt: 'asc' }],
      select: { id: true, userId: true, role: true, status: true, acceptedAt: true },
    })

    // The display name, never the sealed legal name: this is a roster of
    // colleagues, not an identity record, and the public byline is what the
    // rest of the platform shows for a person.
    const users = await prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.userId) } },
      select: { id: true, displayName: true },
    })
    const names = new Map(users.map((u) => [u.id, u.displayName]))

    return NextResponse.json({
      members: rows.map((row) => ({
        id: row.id,
        name: names.get(row.userId) ?? 'Member',
        role: row.role,
        status: row.status,
        acceptedAt: row.acceptedAt,
        isYou: row.userId === auth.actor.userId,
      })),
    })
  } catch (err) {
    return serverError('member list', err)
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ contributorId: string }> }
) {
  const { contributorId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error
  if (!canInvite(auth.actor.role)) {
    return forbidden('Only an owner of this contributor account can invite people.')
  }

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 })
  }
  const parsed = inviteSchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter an email address and a role.' }, { status: 400 })
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true },
    })
    if (!user) {
      // Deliberately explicit. The alternative -- a silent "invitation sent"
      // for an address with no account -- leaves an elder waiting for an email
      // that was never going to arrive.
      return NextResponse.json(
        {
          error:
            'That address has no MyVow account yet. Ask them to create one, then invite them again.',
        },
        { status: 404 }
      )
    }

    const result = await inviteMember({
      contributorId,
      userId: user.id,
      role: parsed.data.role,
      invitedByUserId: auth.actor.userId,
    })
    if (!result.created) {
      return NextResponse.json(
        { error: 'That person is already on this roster.' },
        { status: 409 }
      )
    }

    return NextResponse.json(
      {
        inviteToken: result.inviteToken,
        invitePath: `/knowledge/invites/${result.inviteToken}`,
        message: 'Send them this link. It can be used once, by them only.',
      },
      { status: 201 }
    )
  } catch (err) {
    return serverError('member invite', err)
  }
}
