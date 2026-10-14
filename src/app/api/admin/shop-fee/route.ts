/**
 * GET/POST /api/admin/shop-fee -- the shop's admin fee (Slice 23, Model A):
 * what MyVow adds to a shop product's price, as a percentage or a flat amount
 * per unit. Charged to the BUYER; the seller still receives the full product
 * price. Not the coaching commission (platform-fee) and not the boost fee.
 *
 * Versioned like the platform fee: a change retires the current row and
 * inserts a new one, under an advisory lock so two admins saving at once
 * cannot leave two fees live, and fees already frozen onto past order lines
 * are untouched.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { handle, HttpError, requireActor, parseBody } from '@/lib/coach-storefront/http'

export const dynamic = 'force-dynamic'

async function requireAdmin() {
  const actor = await requireActor()
  if (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') throw new HttpError(403, 'Forbidden')
  return actor
}

// A percentage up to 50% (in basis points) or a flat fee up to $100 per unit:
// anything beyond is far likelier a typo than a decision.
const bodySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('PERCENT'), amount: z.number().int().min(0).max(5000), note: z.string().trim().max(300).optional() }),
  z.object({ kind: z.literal('FLAT'), amount: z.number().int().min(0).max(10_000), note: z.string().trim().max(300).optional() }),
])

export async function GET() {
  return handle(async () => {
    await requireAdmin()
    const history = await prisma.shopFeeSetting.findMany({ orderBy: { effectiveFrom: 'desc' }, take: 20 })
    return NextResponse.json({ current: history.find((h) => h.retiredAt === null) ?? null, history })
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireAdmin()
    const data = await parseBody(req, bodySchema)
    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'shop-fee-setting'}))`
      await tx.shopFeeSetting.updateMany({ where: { retiredAt: null }, data: { retiredAt: new Date() } })
      return tx.shopFeeSetting.create({
        data: { kind: data.kind, amount: data.amount, effectiveFrom: new Date(), changedByUserId: actor.userId, note: data.note || null },
      })
    })
    return NextResponse.json(created, { status: 201 })
  })
}
