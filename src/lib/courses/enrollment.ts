import crypto from 'crypto'
import { PrismaClient } from '@prisma/client'
import { stripe } from '@/lib/stripe'
import { validateDiscountCode } from '@/lib/pricing/discounts'
import { activeChurchIdsForSubject } from '@/lib/church/membership'
import { priceForTier, canInvitePartner } from '@/lib/courses/enrollment-rules'

// Re-exported so callers have one import site; the rules live apart because
// this module constructs the Stripe client at import time.
export { priceForTier, canInvitePartner }

const prisma = new PrismaClient()

/**
 * Buys a course.
 *
 * A direct platform charge -- no escrow, because no counselor delivers this
 * and there is nothing to hold pending delivery.
 */
export async function createEnrollment(input: {
  courseId: string
  purchaserSubjectId: string
  tier: 'SINGLE' | 'COUPLE'
  clientEmail: string
  discountCode: string | null
  successUrl: string
  cancelUrl: string
}): Promise<{ enrollmentId: string; checkoutUrl: string }> {
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: {
      id: true,
      title: true,
      singlePriceCents: true,
      couplePriceCents: true,
      currency: true,
      isPublished: true,
    },
  })
  if (!course) throw new Error(`Unknown course ${input.courseId}`)
  if (!course.isPublished) throw new Error('That course is not available yet.')

  const listPrice = priceForTier(course, input.tier)

  // The C2a discount engine, reused rather than reimplemented. A course sale
  // has no counselor, so only PLATFORM codes can apply -- passing a sentinel
  // counselor id makes any COUNSELOR code fail OWNER_MISMATCH, which is the
  // correct outcome and the reason ownership is checked first.
  let discountCents = 0
  let discountCodeId: string | null = null
  if (input.discountCode) {
    const record = await prisma.discountCode.findUnique({
      where: { code: input.discountCode.trim().toUpperCase() },
    })
    if (record) {
      const subjectRedemptions = await prisma.discountRedemption.count({
        where: { codeId: record.id, subjectId: input.purchaserSubjectId },
      })
      // A church code should work on a course -- that is the main reason a
      // church wants one.
      const subjectChurchIds = await activeChurchIdsForSubject(input.purchaserSubjectId)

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
          counselorId: '__course_sale__',
          subjectChurchIds,
          currency: course.currency,
          grossCents: listPrice,
          subjectRedemptions,
          now: new Date(),
        }
      )
      if (verdict.status === 'APPROVED') {
        discountCents = verdict.discountCents
        discountCodeId = record.id
      }
    }
  }

  const paidCents = Math.max(0, listPrice - discountCents)

  const enrollment = await prisma.courseEnrollment.create({
    data: {
      courseId: course.id,
      purchaserSubjectId: input.purchaserSubjectId,
      tier: input.tier,
      seatCount: input.tier === 'COUPLE' ? 2 : 1,
      paidCents,
      currency: course.currency,
      gatewayPaymentRef: `pending_${crypto.randomUUID()}`,
    },
    select: { id: true },
  })

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: input.clientEmail,
    line_items: [
      {
        price_data: {
          currency: course.currency.toLowerCase(),
          product_data: {
            name: `${course.title} (${input.tier === 'COUPLE' ? 'couple' : 'one person'})`,
          },
          unit_amount: paidCents,
        },
        quantity: 1,
      },
    ],
    metadata: { type: 'course_enrollment', enrollmentId: enrollment.id },
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
  })
  if (!session.url) throw new Error('Stripe returned a checkout session with no URL')

  await prisma.courseEnrollment.update({
    where: { id: enrollment.id },
    data: { gatewayPaymentRef: session.id },
  })

  if (discountCodeId) {
    await prisma.discountRedemption.create({
      data: {
        codeId: discountCodeId,
        subjectId: input.purchaserSubjectId,
        // Keyed to the enrollment. escrowId is a plain unique column rather
        // than a foreign key, so a course sale can use it.
        escrowId: enrollment.id,
        discountCents,
      },
    })
    await prisma.discountCode.update({
      where: { id: discountCodeId },
      data: { currentRedemptions: { increment: 1 } },
    })
  }

  return { enrollmentId: enrollment.id, checkoutUrl: session.url }
}

/**
 * Accepts a partner invite.
 *
 * Single-use: the token is cleared on acceptance, so a forwarded invite email
 * cannot enroll a third person.
 */
export async function acceptPartnerInvite(input: {
  token: string
  subjectId: string
}): Promise<{ enrollmentId: string }> {
  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { partnerInviteToken: input.token },
    select: { id: true, tier: true, partnerSubjectId: true, partnerAcceptedAt: true },
  })
  if (!enrollment) throw new Error('That invitation is no longer valid.')

  const check = canInvitePartner({
    tier: enrollment.tier,
    partnerSubjectId: enrollment.partnerSubjectId,
    partnerAcceptedAt: enrollment.partnerAcceptedAt,
  })
  if (!check.ok) throw new Error('That invitation is no longer valid.')

  await prisma.courseEnrollment.update({
    where: { id: enrollment.id },
    data: {
      partnerSubjectId: input.subjectId,
      partnerAcceptedAt: new Date(),
      partnerInviteToken: null,
    },
  })

  return { enrollmentId: enrollment.id }
}
