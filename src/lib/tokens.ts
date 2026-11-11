import crypto from 'crypto'
import { prisma } from '@/lib/prisma'

/**
 * One-time tokens for email verification, password reset and newsletter
 * confirmation.
 *
 * Both ride on NextAuth's `VerificationToken` table. The `identifier` column is
 * namespaced by purpose so a reset token can never be replayed as a
 * verification token (or vice versa).
 */

export type TokenPurpose = 'verify-email' | 'reset-password' | 'newsletter-confirm'

const TTL_MS: Record<TokenPurpose, number> = {
  'verify-email': 24 * 60 * 60 * 1000, // 24 hours
  'reset-password': 60 * 60 * 1000, //  1 hour
  // Double opt-in: the address is added to the marketing list only once its
  // owner clicks. A week, because newsletter mail is not read the same day.
  'newsletter-confirm': 7 * 24 * 60 * 60 * 1000,
}

function identifierFor(purpose: TokenPurpose, email: string) {
  return `${purpose}:${email.toLowerCase()}`
}

/** Issue a fresh token, invalidating any outstanding ones for the same purpose. */
export async function createToken(purpose: TokenPurpose, email: string): Promise<string> {
  const identifier = identifierFor(purpose, email)

  await prisma.verificationToken.deleteMany({ where: { identifier } })

  const token = crypto.randomBytes(32).toString('hex')
  await prisma.verificationToken.create({
    data: {
      identifier,
      token,
      expires: new Date(Date.now() + TTL_MS[purpose]),
    },
  })

  return token
}

/**
 * Look a token up without burning it: the email it was issued for, or null
 * when it is unknown, expired, or for another purpose.
 *
 * For a caller whose real work can fail after the token is checked -- the
 * newsletter confirmation calls Mailtrap -- so that a failure leaves the link
 * working for a retry. Such a caller must still consumeToken once the work is
 * done, or the link stays reusable until it expires.
 */
export async function peekToken(purpose: TokenPurpose, token: string): Promise<string | null> {
  if (!token) return null
  const record = await prisma.verificationToken.findUnique({ where: { token } })
  if (!record) return null
  const prefix = `${purpose}:`
  if (!record.identifier.startsWith(prefix)) return null
  if (record.expires.getTime() < Date.now()) return null
  return record.identifier.slice(prefix.length)
}

/**
 * Consume a token. Returns the email it was issued for, or null when the token
 * is unknown, expired, or was issued for a different purpose. Tokens are
 * single-use: a successful lookup deletes the row.
 */
export async function consumeToken(purpose: TokenPurpose, token: string): Promise<string | null> {
  if (!token) return null

  const record = await prisma.verificationToken.findUnique({ where: { token } })
  if (!record) return null

  const prefix = `${purpose}:`
  if (!record.identifier.startsWith(prefix)) return null

  // Always burn the row, even when expired, so it cannot be retried.
  await prisma.verificationToken.delete({ where: { token } }).catch(() => {})

  if (record.expires.getTime() < Date.now()) return null

  return record.identifier.slice(prefix.length)
}
