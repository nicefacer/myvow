import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { generateChallenge } from 'capjs-core'
import { CAP_SCOPE, getCapSecret, isCapConfigured, pruneExpiredKeys } from '@/lib/cap'
import { rateLimit } from '@/lib/rate-limit'

/**
 * Cap challenge issuer.
 *
 * The widget POSTs here to collect a proof-of-work challenge, solves it in a
 * WebAssembly worker, then posts the solutions to /api/cap/redeem.
 */
export async function POST(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `cap-challenge:${ip}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  if (!isCapConfigured()) {
    return NextResponse.json(
      { error: 'Captcha is not configured on this server.' },
      { status: 503 }
    )
  }

  // Cheap opportunistic sweep so expired rows never accumulate.
  if (Math.random() < 0.05) void pruneExpiredKeys()

  try {
    const challenge = await generateChallenge(getCapSecret(), {
      scope: CAP_SCOPE,
      instrumentation: true,
    })

    return NextResponse.json(challenge)
  } catch (err) {
    console.error('[cap] challenge generation failed', err)
    return NextResponse.json({ error: 'Could not create a challenge.' }, { status: 500 })
  }
}

/**
 * Availability probe used by the widget so a keyless development environment
 * does not leave the form permanently unsubmittable. It reveals only whether
 * a secret is present — never the secret itself.
 */
export async function GET() {
  return NextResponse.json({ configured: isCapConfigured() })
}
