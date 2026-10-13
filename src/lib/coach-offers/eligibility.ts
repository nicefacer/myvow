/**
 * Whether a coach can send an in-chat offer at all.
 *
 * An offer is charged through escrow, and createBooking refuses a counselor
 * who is unapproved or has payouts disabled. That refusal is moved to COMPOSE
 * time here, so a buyer never sees an offer that cannot be charged or paid
 * out: taking money that cannot be paid out is worse than refusing the sale.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export type OfferEligibility =
  | { ok: true; counselorId: string; handle: string }
  | { ok: false; reason: 'NO_PROFILE' | 'NOT_PAYABLE' }

/** The sentence a coach sees when she cannot send an offer yet. */
export const NOT_PAYABLE_MESSAGE =
  'Finish payout onboarding before sending offers: a client cannot pay an offer until you can be paid.'

export async function offerEligibility(userId: string): Promise<OfferEligibility> {
  const profile = await prisma.coachProfile.findUnique({
    where: { userId },
    select: {
      handle: true,
      counselor: { select: { id: true, isApproved: true, payoutsEnabled: true } },
    },
  })
  if (!profile) return { ok: false, reason: 'NO_PROFILE' }
  const counselor = profile.counselor
  if (!counselor || !counselor.isApproved || !counselor.payoutsEnabled) {
    return { ok: false, reason: 'NOT_PAYABLE' }
  }
  return { ok: true, counselorId: counselor.id, handle: profile.handle }
}
