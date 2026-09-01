import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z
  .object({
    pricingModel: z.enum(['FIXED', 'SLIDING_SCALE', 'INTRO', 'PACKAGE', 'RETAINER']),
    priceCents: z.number().int().min(0).max(100_000_00),
    minPriceCents: z.number().int().min(0).nullable().optional(),
    maxPriceCents: z.number().int().min(0).nullable().optional(),
    introPerClientLimit: z.number().int().min(1).max(5).optional(),
    /** Required for PACKAGE. priceCents is the total for all sessions. */
    packageSessionCount: z.number().int().min(2).max(52).nullable().optional(),
  })
  .refine(
    (v) =>
      v.pricingModel !== 'SLIDING_SCALE' ||
      (typeof v.minPriceCents === 'number' &&
        typeof v.maxPriceCents === 'number' &&
        v.minPriceCents <= v.maxPriceCents),
    { message: 'A sliding scale needs a minimum and a maximum, with the minimum lower.' }
  )
  .refine((v) => v.pricingModel !== 'PACKAGE' || typeof v.packageSessionCount === 'number', {
    message: 'A package needs to say how many sessions it contains.',
  })
  .refine((v) => v.pricingModel !== 'RETAINER' || v.priceCents > 0, {
    message: 'A monthly retainer needs a price.',
  })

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
      // Cleared when the model is not a package, so a stale session count
      // cannot resurface if the counselor switches back later.
      packageSessionCount:
        parsed.data.pricingModel === 'PACKAGE' ? (parsed.data.packageSessionCount ?? null) : null,
    },
    select: { id: true, pricingModel: true, priceCents: true },
  })

  return NextResponse.json(updated)
}
