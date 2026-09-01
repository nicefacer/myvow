import { PrismaClient } from '@prisma/client'
import { validateDiscountCode } from '@/lib/pricing/discounts'
import { activeChurchIdsForSubject } from '@/lib/church/membership'

const prisma = new PrismaClient()

/**
 * Looks a code up and validates it against this sale.
 *
 * The client-facing error is deliberately identical for an unknown code and
 * one belonging to a different counselor. Distinguishing them would let anyone
 * probe for other counselors' live promotions.
 */
export async function resolveDiscount(input: {
  code: string | null
  counselorId: string
  currency: string
  grossCents: number
  subjectId: string
}): Promise<{ discountCents: number; codeId: string | null; error: string | null }> {
  if (!input.code) return { discountCents: 0, codeId: null, error: null }

  const record = await prisma.discountCode.findUnique({
    where: { code: input.code.trim().toUpperCase() },
  })
  if (!record) {
    return { discountCents: 0, codeId: null, error: 'That code is not valid for this booking.' }
  }

  const subjectRedemptions = await prisma.discountRedemption.count({
    where: { codeId: record.id, subjectId: input.subjectId },
  })

  const subjectChurchIds = await activeChurchIdsForSubject(input.subjectId)

  const verdict = validateDiscountCode(
    {
      ownerType: record.ownerType,
      ownerCounselorId: record.ownerCounselorId,
      ownerChurchId: record.ownerChurchId,
      discountType: record.discountType,
      discountValue: record.discountValue,
      currency: record.currency,
      maxRedemptions: record.maxRedemptions,
      currentRedemptions: record.currentRedemptions,
      perClientLimit: record.perClientLimit,
      validFrom: record.validFrom,
      validUntil: record.validUntil,
      isActive: record.isActive,
    },
    {
      counselorId: input.counselorId,
      subjectChurchIds,
      currency: input.currency,
      grossCents: input.grossCents,
      subjectRedemptions,
      now: new Date(),
    }
  )

  if (verdict.status === 'REJECTED') {
    // OWNER_MISMATCH is reported as "not valid for this booking", the same as
    // an unknown code, so nothing leaks about other counselors' promotions.
    const message =
      verdict.reason === 'COUPON_EXPIRED'
        ? 'That code has expired.'
        : verdict.reason === 'MAX_REDEMPTIONS_REACHED'
          ? 'That code has been fully redeemed.'
          : verdict.reason === 'PER_CLIENT_LIMIT_REACHED'
            ? 'You have already used that code.'
            : 'That code is not valid for this booking.'
    return { discountCents: 0, codeId: null, error: message }
  }

  return { discountCents: verdict.discountCents, codeId: record.id, error: null }
}

/**
 * Resolves the signed-in user to their counselor row.
 *
 * Every counselor-facing pricing route authorises through this rather than
 * trusting an id in the request, so one counselor cannot edit another's prices
 * or codes.
 */
export async function counselorForEmail(
  email: string
): Promise<{ id: string; userId: string | null } | null> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!user) return null
  return prisma.counselor.findUnique({
    where: { userId: user.id },
    select: { id: true, userId: true },
  })
}
