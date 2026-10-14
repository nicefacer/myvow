import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody, HttpError } from '@/lib/coach-storefront/http'
import { updateService, deleteService, ServiceInUseError } from '@/lib/coach-storefront/services'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ serviceId: string }> }

const patchSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(2000).nullable(),
    priceCents: z.number().int().min(0).max(100_000_000),
    currency: z.string().trim().regex(/^[A-Za-z]{3}$/, 'Currency must be a 3-letter code').toUpperCase(),
    // SLIDING_SCALE (needs min/max bounds) and PACKAGE (needs a session count) are
    // deliberately excluded: this form collects neither, so accepting them would
    // store incoherent rows that escrow and booking read. Add them back only
    // together with those fields and a superRefine.
    pricingModel: z.enum(['FIXED', 'INTRO', 'RETAINER']),
    durationMinutes: z.number().int().min(1).max(10_080).nullable(),
    durationLabel: z.string().trim().max(60).nullable(),
    deliveryMode: z.enum(['VIDEO', 'IN_PERSON', 'ASYNC']),
    sortOrder: z.number().int().min(0).max(999),
  })
  .partial()

export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-sessions')
    const { profileId } = await requireOwnerProfile()
    const { serviceId } = await ctx.params
    const input = await parseBody(req, patchSchema)
    const service = await updateService(profileId, serviceId, input)
    // 404, not 403: a 403 would confirm that another coach's id exists.
    if (!service) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ service })
  })
}

export async function DELETE(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-sessions')
    const { profileId } = await requireOwnerProfile()
    const { serviceId } = await ctx.params
    let removed: boolean
    try {
      removed = await deleteService(profileId, serviceId)
    } catch (err) {
      if (err instanceof ServiceInUseError) throw new HttpError(409, err.message)
      throw err
    }
    if (!removed) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  })
}
