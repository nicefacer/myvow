import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { generateRegistrationOptions } from '@simplewebauthn/server'
import { prisma } from '@/lib/prisma'
import { getRpId, rpContext, RP_NAME } from '@/lib/webauthn'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = await prisma.user.findUnique({
    where: { id: (session.user as any).id },
    include: { passkeys: true }
  })

  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: getRpId(rpContext(request).host),
    userID: new TextEncoder().encode(user.id),
    userName: user.email,
    attestationType: 'none',
    excludeCredentials: user.passkeys.map(passkey => ({
      id: passkey.credentialID,
      transports: passkey.transports ? (JSON.parse(passkey.transports) as AuthenticatorTransport[]) : undefined,
    })),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'preferred',
    },
  })

  // Park the challenge for the verify step.
  await prisma.user.update({
    where: { id: user.id },
    data: { webauthnChallenge: options.challenge }
  })

  return NextResponse.json(options)
}
