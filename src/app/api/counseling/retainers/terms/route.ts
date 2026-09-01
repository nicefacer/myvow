import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { buildRetainerTerms } from '@/lib/pricing/rosca'

const querySchema = z.object({
  serviceId: z.string().min(1),
  // Validated here rather than left to Prisma: a malformed uuid makes the
  // query throw, which would surface as a 500 on what is a public route.
  counselorId: z.string().uuid(),
})

/**
 * The disclosure a client must read before the payment field appears.
 *
 * Served from the same builder the subscribe route uses to write the stored
 * evidence, so what the client is shown and what is recorded cannot drift.
 *
 * Deliberately public: ROSCA requires the terms to be available before anyone
 * commits to anything, and gating them behind a login would defeat that.
 */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const parsed = querySchema.safeParse({
    serviceId: url.searchParams.get('serviceId'),
    counselorId: url.searchParams.get('counselorId'),
  })
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }
  const { serviceId, counselorId } = parsed.data

  const service = await prisma.coachService.findUnique({
    where: { id: serviceId },
    select: { priceCents: true, currency: true, pricingModel: true },
  })
  const counselor = await prisma.counselor.findUnique({
    where: { id: counselorId },
    select: { firstName: true, lastName: true },
  })
  // One not-found for either, so this cannot be used to probe which ids exist.
  if (!service || !counselor) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (service.pricingModel !== 'RETAINER') {
    return NextResponse.json({ error: 'This service is not a monthly retainer.' }, { status: 400 })
  }

  return NextResponse.json({
    termsText: buildRetainerTerms({
      counselorName: `${counselor.firstName} ${counselor.lastName}`,
      monthlyPriceCents: service.priceCents,
      currency: service.currency,
    }),
  })
}
