import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { verifyCapToken } from '@/lib/cap'

/**
 * Standalone captcha gate for the login form.
 *
 * Sign-in itself goes through NextAuth's credentials provider, which has no
 * hook for an extra field, so the browser clears this check first. Registration
 * verifies its captcha inline instead (see /api/auth/register).
 */
export async function POST(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `captcha:${ip}`, limit: 20, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  }

  const { token } = await request.json().catch(() => ({ token: null }))

  const result = await verifyCapToken(token)
  if (!result.success) {
    return NextResponse.json({ error: result.error ?? 'Captcha failed' }, { status: 400 })
  }

  return NextResponse.json({ ok: true })
}
