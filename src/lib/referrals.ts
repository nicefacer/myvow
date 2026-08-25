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

/** Attribute a completed signup. Safe to call with an unknown or absent code. */
export async function recordReferralConversion(code: string | undefined | null) {
  if (!code) return
  try {
    await prisma.referralLink.update({
      where: { code },
      data: { conversions: { increment: 1 } },
    })
  } catch {
    /* unknown code — nothing to attribute */
  }
}
