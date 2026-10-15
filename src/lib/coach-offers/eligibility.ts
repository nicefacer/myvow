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
  | { ok: true; counselorId: string; handle: string; profileId: string }
  | { ok: false; reason: 'NO_PROFILE' | 'NOT_PAYABLE' }

/** The sentence a coach sees when she cannot send an offer yet. */
export const NOT_PAYABLE_MESSAGE =
  'Offers can be sent once your coach account is approved.'

export async function offerEligibility(userId: string): Promise<OfferEligibility> {
  const profile = await prisma.coachProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      handle: true,
      counselor: { select: { id: true, isApproved: true } },
    },
  })
  if (!profile) return { ok: false, reason: 'NO_PROFILE' }
  const counselor = profile.counselor
  // No payout (bank) account is needed (owner decision 2026-10-14): an
  // accepted offer's money is released into the coach's wallet, and only a
  // withdrawal from the wallet needs one.
  if (!counselor || !counselor.isApproved) {
    return { ok: false, reason: 'NOT_PAYABLE' }
  }
  return { ok: true, counselorId: counselor.id, handle: profile.handle, profileId: profile.id }
}
