import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import crypto from 'crypto'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { counselorForEmail } from '@/lib/pricing/redeem'

const bodySchema = z
  .object({
    /** Omitted for a private single-use code, which is generated. */
    code: z
      .string()
      .min(4)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/, 'Letters, numbers, hyphens and underscores only.')
      .optional(),
    discountType: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
    /** Basis points for PERCENTAGE, minor units for FIXED_AMOUNT. */
    discountValue: z.number().int().min(1),
    currency: z.string().length(3).optional(),
    maxRedemptions: z.number().int().min(1).max(100_000).default(100),
    perClientLimit: z.number().int().min(1).max(10).default(1),
    validFrom: z.string().datetime(),
    validUntil: z.string().datetime(),
    isSingleUse: z.boolean().default(false),
    note: z.string().max(200).optional(),
  })
  .refine((v) => v.discountType !== 'PERCENTAGE' || v.discountValue <= 10_000, {
    message: 'A percentage discount cannot exceed 100%.',
  })
  .refine((v) => v.discountType !== 'FIXED_AMOUNT' || !!v.currency, {
    message: 'A fixed-amount discount needs a currency.',
  })
  .refine((v) => new Date(v.validFrom) < new Date(v.validUntil), {
    message: 'The end date must be after the start date.',
  })

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const counselor = await counselorForEmail(session.user.email)
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const codes = await prisma.discountCode.findMany({
    where: { ownerCounselorId: counselor.id },
    orderBy: { createdAt: 'desc' },
  })
  return NextResponse.json({ codes })
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const counselor = await counselorForEmail(session.user.email)
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid code' },
      { status: 400 }
    )
  }

  // A private code is generated rather than chosen: a guessable code handed to
  // a single family is not private.
  const code = (
    parsed.data.code ?? `PV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`
  ).toUpperCase()

  try {
    const created = await prisma.discountCode.create({
      data: {
        code,
        // Ownership comes from the session, never the request body.
        ownerType: 'COUNSELOR',
        ownerCounselorId: counselor.id,
        discountType: parsed.data.discountType,
        discountValue: parsed.data.discountValue,
        currency: parsed.data.discountType === 'FIXED_AMOUNT' ? parsed.data.currency : null,
        maxRedemptions: parsed.data.isSingleUse ? 1 : parsed.data.maxRedemptions,
        perClientLimit: parsed.data.perClientLimit,
        validFrom: new Date(parsed.data.validFrom),
        validUntil: new Date(parsed.data.validUntil),
        isSingleUse: parsed.data.isSingleUse,
        note: parsed.data.note ?? null,
      },
    })
    return NextResponse.json(created, { status: 201 })
  } catch {
    // The unique constraint on `code` is the only realistic failure here, and
    // the message must not reveal whose code it collided with.
    return NextResponse.json({ error: 'That code is already taken.' }, { status: 409 })
  }
}
