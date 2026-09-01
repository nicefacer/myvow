import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z
  .object({
    pricingModel: z.enum(['FIXED', 'SLIDING_SCALE', 'INTRO']),
    priceCents: z.number().int().min(0).max(100_000_00),
    minPriceCents: z.number().int().min(0).nullable().optional(),
    maxPriceCents: z.number().int().min(0).nullable().optional(),
    introPerClientLimit: z.number().int().min(1).max(5).optional(),
  })
  .refine(
    (v) =>
      v.pricingModel !== 'SLIDING_SCALE' ||
      (typeof v.minPriceCents === 'number' &&
        typeof v.maxPriceCents === 'number' &&
        v.minPriceCents <= v.maxPriceCents),
    { message: 'A sliding scale needs a minimum and a maximum, with the minimum lower.' }
  )

export async function PUT(req: Request, { params }: { params: Promise<{ serviceId: string }> }) {
  const { serviceId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid pricing' },
      { status: 400 }
    )
  }

  // Ownership comes from the session and the service's own profile, never
  // from anything in the request body.
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const service = await prisma.coachService.findUnique({
    where: { id: serviceId },
    select: { id: true, profile: { select: { userId: true } } },
  })
  if (!service || service.profile.userId !== user?.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const updated = await prisma.coachService.update({
    where: { id: serviceId },
    data: {
      pricingModel: parsed.data.pricingModel,
      priceCents: parsed.data.priceCents,
      // Bounds are cleared when the model is not a sliding scale, so a stale
      // range cannot resurface if the counselor switches back later.
      minPriceCents:
        parsed.data.pricingModel === 'SLIDING_SCALE' ? (parsed.data.minPriceCents ?? null) : null,
      maxPriceCents:
        parsed.data.pricingModel === 'SLIDING_SCALE' ? (parsed.data.maxPriceCents ?? null) : null,
      introPerClientLimit: parsed.data.introPerClientLimit ?? 1,
    },
    select: { id: true, pricingModel: true, priceCents: true },
  })

  return NextResponse.json(updated)
}
