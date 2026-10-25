/**
 * /api/admin/money/write-offs -- the debts MyVow is carrying, and the decision
 * to bear one (owner's ruling, 2026-10-20).
 *
 *   GET   sellers whose wallet is in debt, worst first.
 *   POST  { userId, reason, amountCents? }  write some or all of it off.
 *
 * A chargeback can leave a seller owing more than they earned (amendment M2),
 * which the owner accepted along with its remedy: "we shall write off some
 * debts when necessary and bear it." This is that remedy, and it is a named
 * person's decision like every other movement of money here.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { sellersInDebt, writeOffDebt } from '@/lib/money/write-off'

const bodySchema = z.object({
  userId: z.string().trim().min(1).max(64),
  reason: z.string().min(10).max(200),
  /** Omitted writes off the whole debt. */
  amountCents: z.number().int().positive().optional(),
})

async function admin(): Promise<{ id: string } | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) return null
  return { id: user.id }
}

export async function GET() {
  const me = await admin()
  if (!me) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ debts: await sellersInDebt() })
}

export async function POST(req: Request) {
  const me = await admin()
  if (!me) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Name the seller and say why this is being written off.' }, { status: 400 })
  }

  try {
    const result = await writeOffDebt({
      adminUserId: me.id,
      userId: parsed.data.userId,
      reason: parsed.data.reason,
      amountCents: parsed.data.amountCents,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error('[money] a write-off failed', error)
    return NextResponse.json({ error: 'Could not write that off.' }, { status: 500 })
  }
}
