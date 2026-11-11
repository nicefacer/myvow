import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { validateChallenge } from 'capjs-core'
import {
  CAP_SCOPE,
  claimKey,
  getCapSecret,
  isCapConfigured,
  nonceKeyFor,
  tokenKeyFor,
} from '@/lib/cap'
import { rateLimit } from '@/lib/rate-limit'

/**
 * Cap redeem endpoint.
 *
 * Validates the solved challenge and, on success, stores the resulting token
 * key so the protected form handler can consume it exactly once. Replay
 * protection is enforced by `consumeNonce`, which is atomic because it maps to
 * a primary-key insert.
 */
export async function POST(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `cap-redeem:${ip}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  if (!isCapConfigured()) {
    return NextResponse.json(
      { error: 'Captcha is not configured on this server.' },
      { status: 503 }
    )
  }

  const body = await request.json().catch(() => null)
  if (!body?.token || !body?.solutions) {
    return NextResponse.json({ success: false, reason: 'malformed_request' }, { status: 400 })
  }

  try {
    const result = await validateChallenge(
      getCapSecret(),
      {
        token: body.token,
        solutions: body.solutions,
        instr: body.instr,
        instr_blocked: body.instr_blocked,
        instr_timeout: body.instr_timeout,
      },
      {
        scope: CAP_SCOPE,
        // Atomic single-use claim — false means this solution was already spent.
        consumeNonce: (signatureHex: string, ttlMs: number) =>
          claimKey(nonceKeyFor(signatureHex), ttlMs),
      }
    )

    if (!result.success) {
      return NextResponse.json({ success: false, reason: result.reason }, { status: 400 })
    }

    // Park the token so the form handler can redeem it once. `tokenKey` is
    // cap-core's `<id>:<sha256(verifier)>`; tokenKeyFor rebuilds the same value
    // from the token the browser will submit.
    const ttlMs = Math.max(result.expires - Date.now(), 1000)
    await claimKey(tokenKeyFor(result.token), ttlMs)

    return NextResponse.json({
      success: true,
      token: result.token,
      expires: result.expires,
    })
  } catch (err) {
    console.error('[cap] redeem failed', err)
    return NextResponse.json({ success: false, reason: 'internal_error' }, { status: 500 })
  }
}
