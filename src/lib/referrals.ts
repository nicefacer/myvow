import crypto from 'crypto'
import { prisma } from '@/lib/prisma'

/**
 * Ambassador referral links.
 *
 * Every ambassador gets a general link on first visit to their dashboard.
 * /r/<code> records the click and forwards to registration; a completed
 * signup carrying the code is attributed back as a conversion.
 */

/** Short, unambiguous code — no vowels, so it cannot spell anything. */
function generateCode(): string {
  const alphabet = '23456789BCDFGHJKLMNPQRSTVWXYZ'
  const bytes = crypto.randomBytes(8)
  let code = ''
  for (let i = 0; i < 8; i++) {
    code += alphabet[bytes[i] % alphabet.length]
  }
  return code
}

/** Fetch this ambassador's links, creating the default one if none exist. */
export async function getOrCreateReferralLinks(userId: string) {
  const existing = await prisma.referralLink.findMany({
    where: { userId, isActive: true },
    orderBy: { createdAt: 'asc' },
  })
  if (existing.length > 0) return existing

  // Retry on the (very unlikely) code collision.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const created = await prisma.referralLink.create({
        data: { userId, code: generateCode() },
      })
      return [created]
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err
    }
  }

  throw new Error('Could not allocate a referral code.')
}

/** Record a click. Returns the link, or null when the code is unknown. */
export async function recordReferralClick(code: string) {
  try {
    return await prisma.referralLink.update({
      where: { code },
      data: { clicks: { increment: 1 } },
    })
  } catch {
    return null
  }
}

/**
 * Attribute a completed signup. Safe to call with an unknown or absent code.
 *
 * When `referredUserId` is supplied (Slice 5 friends), this also records
 * WHICH member came from WHICH link in ReferralAttribution -- the aggregate
 * `conversions` counter above cannot answer "did this specific friend
 * convert", which is what the affiliate payout on their first ChatRestore
 * purchase needs (see activateAiSubscription's caller in stripe-checkout.ts).
 * A member is attributed once, ever: the @@unique on referredUserId makes a
 * second attempt (e.g. a duplicate webhook or re-registration edge case)
 * a no-op rather than an error.
 */
export async function recordReferralConversion(
  code: string | undefined | null,
  referredUserId?: string
) {
  if (!code) return
  try {
    const link = await prisma.referralLink.update({
      where: { code },
      data: { conversions: { increment: 1 } },
    })
    if (referredUserId && referredUserId !== link.userId) {
      await prisma.referralAttribution
        .create({
          data: { referralLinkId: link.id, referrerUserId: link.userId, referredUserId },
        })
        .catch(() => {
          /* already attributed (or a race) — first attribution wins */
        })
    }
  } catch {
    /* unknown code — nothing to attribute */
  }
}
