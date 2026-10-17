import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { listListingFees, setListingFee } from '@/lib/listings/listings'

/** A listing fee above this is far more likely to be a typo than a price. */
const MAX_LISTING_FEE_CENTS = 500_000

const putSchema = z.object({
  entityType: z.enum(['EVENT', 'PROGRAM']),
  priceCents: z.number().int().min(0).max(MAX_LISTING_FEE_CENTS),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .default('USD'),
  isActive: z.boolean(),
})

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) return null
  return user
}

/** GET /api/admin/listing-fees -- the current fee per listing type (Slice 25c). */
export async function GET() {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ fees: await listListingFees() })
}

/**
 * PUT /api/admin/listing-fees -- set what it costs to list a PAID event or
 * program. Free listings never pay. A fee already frozen onto a request at
 * checkout is not changed by this.
 */
export async function PUT(req: NextRequest) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = putSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  }
  if (parsed.data.isActive && parsed.data.priceCents === 0) {
    return NextResponse.json(
      { error: 'An active fee must be above zero. Turn it off instead to stop paid listings from paying.' },
      { status: 400 }
    )
  }
  const before = await prisma.listingFee.findUnique({ where: { entityType: parsed.data.entityType } })
  const fee = await setListingFee(admin.id, parsed.data)
  await logAudit({
    userId: admin.id,
    action: before ? 'UPDATE' : 'CREATE',
    entity: 'ListingFee',
    entityId: fee.id,
    changes: {
      priceCents: { old: before?.priceCents ?? null, new: fee.priceCents },
      currency: { old: before?.currency ?? null, new: fee.currency },
      isActive: { old: before?.isActive ?? null, new: fee.isActive },
    },
  })
  return NextResponse.json({ fee })
}
