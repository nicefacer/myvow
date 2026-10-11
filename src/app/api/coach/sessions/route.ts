import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { listServices, createService } from '@/lib/coach-storefront/services'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const { profileId } = await requireOwnerProfile()
    return NextResponse.json({ services: await listServices(profileId) })
  })
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  // Integer minor units. A fractional value is a float that slipped in.
  priceCents: z.number().int().min(0).max(100_000_000),
  currency: z.string().trim().length(3).toUpperCase().default('USD'),
  pricingModel: z.enum(['FIXED', 'SLIDING_SCALE', 'INTRO', 'PACKAGE', 'RETAINER']).default('FIXED'),
  durationMinutes: z.number().int().min(1).max(10_080).nullable().optional(),
  durationLabel: z.string().trim().max(60).nullable().optional(),
  deliveryMode: z.enum(['VIDEO', 'IN_PERSON', 'ASYNC']).default('VIDEO'),
  sortOrder: z.number().int().min(0).max(999).default(0),
})

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-sessions')
    const { profileId } = await requireOwnerProfile()
    const input = await parseBody(req, createSchema)
    const service = await createService(profileId, {
      title: input.title,
      description: input.description ?? null,
      priceCents: input.priceCents,
      currency: input.currency,
      pricingModel: input.pricingModel,
      durationMinutes: input.durationMinutes ?? null,
      durationLabel: input.durationLabel ?? null,
      deliveryMode: input.deliveryMode,
      sortOrder: input.sortOrder,
    })
    return NextResponse.json({ service }, { status: 201 })
  })
}
