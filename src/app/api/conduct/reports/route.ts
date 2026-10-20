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

const bodySchema = z.object({
  aboutUserId: z.string().trim().min(1).max(64),
  detail: z.string().min(20).max(4000),
  contextKind: z.string().trim().max(40).optional(),
  contextId: z.string().trim().max(64).optional(),
})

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

  try {
    const result = await reportConduct({
      reporterUserId: user.id,
      aboutUserId: parsed.data.aboutUserId,
      detail: parsed.data.detail,
      contextKind: parsed.data.contextKind,
      contextId: parsed.data.contextId,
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
