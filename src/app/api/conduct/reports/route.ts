/**
 * /api/conduct/reports -- report how somebody behaved, and (for staff) read
 * the queue (plan task C2, amendment M3).
 *
 *   POST { aboutUserId, detail, contextKind?, contextId? }
 *   GET  the open queue, administrators only.
 *
 * This route moves no money and can move none: the conduct track shares
 * nothing with the money system, deliberately, so that an accusation can never
 * become a bargaining chip in a refund.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { ConductRefused, pendingConductReports, reportConduct } from '@/lib/moderation/conduct'
import { claimParties } from '@/lib/disputes/surfaces'

/**
 * Either name the person, or name the CLAIM and let the server work out who
 * the other party is.
 *
 * The second form is what the screens use: a dispute page knows the claim it
 * is on, and resolving the counterparty here means no user id is shipped to a
 * browser to be posted back. It also means a report can only be about somebody
 * the reporter is actually dealing with.
 */
const bodySchema = z.union([
  z.object({
    aboutUserId: z.string().trim().min(1).max(64),
    detail: z.string().min(20).max(4000),
    contextKind: z.string().trim().max(40).optional(),
    contextId: z.string().trim().max(64).optional(),
  }),
  z.object({
    claimId: z.string().uuid(),
    detail: z.string().min(20).max(4000),
  }),
])

async function caller(): Promise<{ id: string; role: string } | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true, role: true } })
}

export async function GET() {
  const user = await caller()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ reports: await pendingConductReports(user) })
  } catch (error) {
    if (error instanceof ConductRefused) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error('[conduct] the queue could not be read', error)
    return NextResponse.json({ error: 'Could not open the queue.' }, { status: 500 })
  }
}

export async function POST(req: Request) {
  const user = await caller()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Tell us who this is about and what happened, in a few sentences.' },
      { status: 400 }
    )
  }

  // The claim form: the other party to a claim this person is in, and nobody
  // else. A claim they are not a party to resolves to nothing, which is the
  // same answer as a claim that does not exist.
  let aboutUserId: string | null = null
  let contextKind: string | undefined
  let contextId: string | undefined
  if ('claimId' in parsed.data) {
    const parties = await claimParties(parsed.data.claimId)
    if (parties) {
      if (parties.buyerUserId === user.id) aboutUserId = parties.sellerUserId
      else if (parties.sellerUserId === user.id) aboutUserId = parties.buyerUserId
    }
    if (!aboutUserId) {
      return NextResponse.json({ error: 'That claim is not one of yours.' }, { status: 404 })
    }
    contextKind = 'claim'
    contextId = parsed.data.claimId
  } else {
    aboutUserId = parsed.data.aboutUserId
    contextKind = parsed.data.contextKind
    contextId = parsed.data.contextId
  }

  try {
    const result = await reportConduct({
      reporterUserId: user.id,
      aboutUserId,
      detail: parsed.data.detail,
      contextKind,
      contextId,
    })
    return NextResponse.json(
      {
        ok: true,
        ...result,
        // Said plainly, because it is the thing people assume otherwise.
        note:
          'A person will read this. It is decided on its own and cannot change a refund, a payout or a ' +
          'dispute -- those are decided on the evidence of the work.',
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof ConductRefused) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    console.error('[conduct] a report could not be filed', error)
    return NextResponse.json({ error: 'Could not send that report.' }, { status: 500 })
  }
}
