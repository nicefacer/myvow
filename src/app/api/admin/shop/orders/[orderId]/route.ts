/**
 * PATCH /api/admin/shop/orders/[orderId] -- shipping and logistics for a paid
 * order of MyVow's physical goods (Slice 23d): status, carrier, tracking.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { updateFulfilment } from '@/lib/shop/admin-orders'
import { requireShopAdmin } from '../../admin'

export const dynamic = 'force-dynamic'

const bodySchema = z
  .object({
    status: z.enum(['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']).optional(),
    carrier: z.string().trim().max(80).nullish(),
    trackingNumber: z.string().trim().max(120).nullish(),
  })
  .strict()

export async function PATCH(req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  return handle(async () => {
    const actor = await requireShopAdmin()
    limitWrites(actor, 'shop-admin', 60)
    const { orderId } = await params
    const input = await parseBody(req, bodySchema)
    return NextResponse.json({ order: await updateFulfilment(orderId, input) })
  })
}
