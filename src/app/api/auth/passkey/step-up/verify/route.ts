import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { verifyAuthenticationResponse } from '@simplewebauthn/server'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getOrigin, getRpId, rpContext } from '@/lib/webauthn'
import { rateLimit } from '@/lib/rate-limit'
import { logAudit } from '@/lib/audit'

/**
 * Verifies the step-up passkey assertion for the current session.
 *
 * On success it stamps `passkeyVerifiedAt`. The NextAuth JWT callback reads
 * that column when the client asks for a session refresh — so the browser can
 * request the upgrade, but only the database can grant it.
 */
export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? 'unknown'
  const { success } = rateLimit({ key: `passkey-stepup:${ip}`, limit: 10, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 })
  }

  const session = await getServerSession(authOptions)
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { id: (session.user as any).id },
    include: { passkeys: true },
  })

  if (!user || !user.isActive || !user.webauthnChallenge) {
    return NextResponse.json({ error: 'No challenge in progress. Please start again.' }, { status: 400 })
  }

  const body = await request.json().catch(() => null)
  if (!body?.id) {
    return NextResponse.json({ error: 'Malformed passkey response.' }, { status: 400 })
  }

  const passkey = user.passkeys.find((pk) => pk.credentialID === body.id)
  if (!passkey) {
    return NextResponse.json({ error: 'That passkey is not registered to this account.' }, { status: 403 })
  }

  try {
    const verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge: user.webauthnChallenge,
      expectedOrigin: getOrigin(rpContext(request).host, rpContext(request).protocol),
      expectedRPID: getRpId(rpContext(request).host),
      credential: {
        id: passkey.credentialID,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: Number(passkey.counter),
        transports: passkey.transports ? JSON.parse(passkey.transports) : undefined,
      },
    })

    if (!verification.verified) {
      await prisma.user.update({
        where: { id: user.id },
        data: { webauthnChallenge: null },
      })
      return NextResponse.json({ verified: false, error: 'Passkey verification failed.' }, { status: 401 })
    }

    await prisma.$transaction([
      prisma.passkeyCredential.update({
        where: { id: passkey.id },
        data: { counter: BigInt(verification.authenticationInfo.newCounter) },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { webauthnChallenge: null, passkeyVerifiedAt: new Date() },
      }),
    ])

    await logAudit({
      userId: user.id,
      userEmail: user.email,
      action: 'LOGIN',
      entity: 'User',
      entityId: user.id,
      ipAddress: ip,
      userAgent: request.headers.get('user-agent') ?? undefined,
    })

    return NextResponse.json({ verified: true })
  } catch (err) {
    console.error('[passkey step-up] verification error', err)
    await prisma.user
      .update({ where: { id: user.id }, data: { webauthnChallenge: null } })
      .catch(() => {})
    return NextResponse.json({ verified: false, error: 'Passkey verification failed.' }, { status: 401 })
  }
}
