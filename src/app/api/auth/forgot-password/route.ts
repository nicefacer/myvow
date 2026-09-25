import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import { rateLimit } from '@/lib/rate-limit'
import { createToken } from '@/lib/tokens'
import { sendPasswordResetEmail } from '@/lib/email'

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

  const ip = request.headers.get('x-forwarded-for') ?? 'unknown'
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
      await sendPasswordResetEmail({ to: user.email, name: identity?.firstName ?? '', token })
    } catch (err) {
      console.error('[forgot-password] reset email failed', err)
    }
  }

  return generic
}
