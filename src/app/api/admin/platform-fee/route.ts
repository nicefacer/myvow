import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z.object({
  feeBps: z.number().int().min(0).max(5000),
  note: z.string().max(300).optional(),
})

export async function GET() {
  const history = await prisma.platformFeeSetting.findMany({
    orderBy: { effectiveFrom: 'desc' },
    take: 20,
  })
  return NextResponse.json({ current: history.find((h) => h.retiredAt === null), history })
}

/**
 * Changes the platform rate by inserting a new version and retiring the old
 * one. Never an update: "what was our rate in March, and who changed it" has
 * to have an answer, and rates already frozen onto escrow rows are untouched.
 *
 * Capped at 5000 bps. A platform fee above 50% is far more likely to be a
 * typo than an intention.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid rate' }, { status: 400 })

  const created = await prisma.$transaction(async (tx) => {
    await tx.platformFeeSetting.updateMany({
      where: { retiredAt: null },
      data: { retiredAt: new Date() },
    })
    return tx.platformFeeSetting.create({
      data: {
        feeBps: parsed.data.feeBps,
        effectiveFrom: new Date(),
        changedByUserId: user.id,
        note: parsed.data.note ?? null,
      },
    })
  })

  return NextResponse.json(created, { status: 201 })
}
