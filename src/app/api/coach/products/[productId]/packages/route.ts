import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, limitWrites, parseBody, requireActor, HttpError } from '@/lib/coach-products/http'
import { replacePackages } from '@/lib/coach-products/products'
import { PACKAGE_TIERS } from '@/lib/coach-products/enums'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ productId: string }> }

const packageSchema = z.object({
  tier: z.enum(PACKAGE_TIERS),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(2000).nullable().optional(),
  priceCents: z.number().int().min(0),
  currency: z.string().trim().length(3).optional(),
  sessionLengthMinutes: z.number().int().min(0).max(100000).nullable().optional(),
  sessionCount: z.number().int().min(0).max(100000).nullable().optional(),
  deliveryDays: z.number().int().min(0).max(3650).nullable().optional(),
  emailSupport: z.boolean().optional(),
  resources: z.array(z.string().trim().max(200)).max(50).optional(),
  originalPriceCents: z.number().int().min(0).nullable().optional(),
  discountPercent: z.number().int().min(0).max(100).nullable().optional(),
  discountEndsAt: z.coerce.date().nullable().optional(),
  couponCode: z.string().trim().max(40).nullable().optional(),
})

const bodySchema = z.object({ packages: z.array(packageSchema).min(1).max(3) })

/** PUT /api/coach/products/[productId]/packages — replace the package set. */
export async function PUT(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-products')
    const { profileId } = await requireOwnerProfile()
    const { productId } = await params
    const { packages } = await parseBody(req, bodySchema)
    const ok = await replacePackages(profileId, productId, packages)
    if (!ok) throw new HttpError(404, 'Product not found.')
    return NextResponse.json({ ok: true })
  })
}
