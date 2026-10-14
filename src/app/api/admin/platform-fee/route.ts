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
  // By session id, not email: the email column is identity data, read only
  // through src/lib/identity.ts.
  const sessionUserId = (session?.user as { id?: unknown } | undefined)?.id
  if (typeof sessionUserId !== 'string' || !sessionUserId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { id: sessionUserId },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid rate' }, { status: 400 })

  const created = await prisma.$transaction(async (tx) => {
    // Serialise changes: without this, two admins saving at once would each
    // retire the old row and each insert a new one, leaving two rates live.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'platform-fee-setting'}))`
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
