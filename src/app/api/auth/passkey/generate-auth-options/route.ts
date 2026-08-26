import { NextRequest, NextResponse } from 'next/server'
import { generateAuthenticationOptions } from '@simplewebauthn/server'
import { prisma } from '@/lib/prisma'
import { getRpId, rpContext } from '@/lib/webauthn'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const email = searchParams.get('email')
  
  if (!email) return NextResponse.json({ error: 'Email required' }, { status: 400 })

  const user = await prisma.user.findUnique({
    where: { email },
    include: { passkeys: true }
  })

  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  const options = await generateAuthenticationOptions({
    rpID: getRpId(rpContext(request).host),
    allowCredentials: user.passkeys.map(passkey => ({
      id: passkey.credentialID,
      transports: passkey.transports ? JSON.parse(passkey.transports) : undefined,
    })),
    userVerification: 'preferred',
  })

  // Park the challenge for the verify step.
  await prisma.user.update({
    where: { id: user.id },
    data: { webauthnChallenge: options.challenge }
  })

  return NextResponse.json(options)
}
