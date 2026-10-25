/**
 * POST /api/conduct/reports/[reportId] -- a named administrator decides a
 * conduct report (plan task C2, amendment M3).
 *
 * Body: { outcome, kind?, expiresAt? }. Omitting `kind` dismisses it; a kind
 * applies a warning, a restriction or removal -- the three section 5a of the
 * Terms names, and no fourth. There is deliberately no money consequence
 * available here.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { ConductRefused, decideConductReport } from '@/lib/moderation/conduct'

const bodySchema = z.object({
  outcome: z.string().min(10).max(2000),
  kind: z.enum(['WARNING', 'RESTRICTION', 'REMOVAL']).optional(),
  expiresAt: z.string().datetime().optional(),
})

export async function POST(req: Request, { params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Say what you decided and why.' }, { status: 400 })
  }

  try {
    const result = await decideConductReport({
      reportId,
      moderator: user,
      outcome: parsed.data.outcome,
      kind: parsed.data.kind,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof ConductRefused) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    console.error('[conduct] a report decision failed', error)
    return NextResponse.json({ error: 'Could not record that decision.' }, { status: 500 })
  }
}
