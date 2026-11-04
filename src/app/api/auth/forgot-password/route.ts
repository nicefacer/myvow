import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import { rateLimit } from '@/lib/rate-limit'
import { createToken } from '@/lib/tokens'
import { brandForRequest, sendAccountPasswordResetEmail } from '@/lib/auth-brand'

/**
 * Starts the password reset flow.
 *
 * The response is identical whether or not the address has an account, so this
 * endpoint cannot be used to enumerate registered emails.
 */
export async function POST(request: NextRequest) {
  const generic = NextResponse.json({
    message: 'If an account exists, a reset link has been sent.',
  })

  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `forgot:${ip}`, limit: 3, windowMs: 300_000 })
  if (!success) return generic

  const { email } = await request.json().catch(() => ({ email: null }))
  if (!email) return generic

  const normalized = String(email).trim().toLowerCase()
  const user = await prisma.user.findUnique({ where: { email: normalized } })

  if (user && user.isActive) {
    const token = await createToken('reset-password', user.email)
    try {
      // Greeting name from the sealed identity record, not off User.
      const identity = await getIdentity(user.id)
      // The reset link has to come back to the host the request was made from.
      // A member who asked to reset from ChatRestore and was handed a main-site
      // link would be setting a password on a site they did not come from.
      await sendAccountPasswordResetEmail({
        brand: brandForRequest(request),
        to: user.email,
        name: identity?.firstName ?? '',
        token,
      })
    } catch (err) {
      console.error('[forgot-password] reset email failed', err)
    }
  }

  return generic
}
