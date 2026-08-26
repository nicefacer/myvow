import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { generateAuthenticationOptions } from '@simplewebauthn/server'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getRpId, rpContext } from '@/lib/webauthn'

/**
 * Step-up challenge for an already password-authenticated session.
 *
 * This is the second layer: the user has a session, but middleware will not
 * let them reach a dashboard until they satisfy the passkey ceremony that
 * starts here.
 */
export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { id: (session.user as any).id },
    include: { passkeys: true },
  })

  if (!user || !user.isActive) {
    return NextResponse.json({ error: 'Account unavailable' }, { status: 403 })
  }

  if (user.passkeys.length === 0) {
    // Nothing to step up against — the caller should enrol a passkey first.
    return NextResponse.json({ error: 'NO_PASSKEY' }, { status: 409 })
  }

  const options = await generateAuthenticationOptions({
    rpID: getRpId(rpContext(request).host),
    allowCredentials: user.passkeys.map((passkey) => ({
      id: passkey.credentialID,
      transports: passkey.transports ? JSON.parse(passkey.transports) : undefined,
    })),
    userVerification: 'preferred',
  })

  await prisma.user.update({
    where: { id: user.id },
    data: { webauthnChallenge: options.challenge },
  })

  return NextResponse.json(options)
}
