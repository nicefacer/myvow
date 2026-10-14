/**
 * GET/POST /api/admin/boost-pricing -- an admin prices boosts per
 * (content type, placement) (spec 6.4). One row per pair, upserted on the
 * pair; a price is set in integer cents, as every other money column here.
 *
 * Changing a price affects only boosts bought afterwards: the amount and the
 * days are frozen onto each PromotionRequest at checkout.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { BOOST_PLACEMENTS, BOOSTABLE_TYPES } from '@/lib/pricing/boost-pricing'

export const dynamic = 'force-dynamic'

async function requireAdmin(): Promise<NextResponse | null> {
  const session = await getServerSession(authOptions)
  const role = (session?.user as { role?: unknown } | undefined)?.role
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return null
}

const bodySchema = z.object({
  entityType: z.enum(BOOSTABLE_TYPES),
  placement: z.enum(BOOST_PLACEMENTS),
  // Up to $10,000; a boost above that is far likelier a typo than a price.
  priceCents: z.number().int().min(1).max(1_000_000),
  durationDays: z.number().int().min(1).max(365),
  isActive: z.boolean().default(true),
})

export async function GET() {
  const refused = await requireAdmin()
  if (refused) return refused
  const pricing = await prisma.boostPricing.findMany({ orderBy: [{ entityType: 'asc' }, { placement: 'asc' }] })
  return NextResponse.json({ pricing })
}

export async function POST(request: Request) {
  const refused = await requireAdmin()
  if (refused) return refused
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return NextResponse.json({ error: `${issue?.path?.join('.') ?? 'body'}: ${issue?.message ?? 'invalid'}` }, { status: 400 })
  }
  const { entityType, placement, priceCents, durationDays, isActive } = parsed.data
  const pricing = await prisma.boostPricing.upsert({
    where: { entityType_placement: { entityType, placement } },
    create: { entityType, placement, priceCents, durationDays, isActive },
    update: { priceCents, durationDays, isActive },
  })
  return NextResponse.json({ pricing }, { status: 200 })
}
