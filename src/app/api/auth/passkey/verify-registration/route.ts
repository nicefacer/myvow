import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { verifyRegistrationResponse } from '@simplewebauthn/server'
import { prisma } from '@/lib/prisma'
import { getOrigin, getRpId, rpContext } from '@/lib/webauthn'

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
  if (!user || !user.webauthnChallenge) return NextResponse.json({ error: 'User or challenge not found' }, { status: 404 })

  const body = await request.json()
  const expectedChallenge = user.webauthnChallenge

  try {
    const verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin: getOrigin(rpContext(request).host, rpContext(request).protocol),
      expectedRPID: getRpId(rpContext(request).host),
    })

    if (verification.verified && verification.registrationInfo) {
      const { credential } = verification.registrationInfo
      const { id, publicKey, counter } = credential

      // Save passkey credential
      await prisma.passkeyCredential.create({
        data: {
          userId: user.id,
          credentialID: id,
          publicKey: Buffer.from(publicKey),
          counter: BigInt(counter),
          transports: JSON.stringify(body.response.transports || []),
        }
      })

      // Mark user as no longer first login and clear temp fields
      await prisma.user.update({
        where: { id: user.id },
        data: {
          webauthnChallenge: null,
          isFirstLogin: false,
          tempPassword: null,
          // Enrolling a passkey satisfies the step-up for this session.
          passkeyVerifiedAt: new Date(),
        }
      })

      return NextResponse.json({ verified: true })
    }
  } catch (error) {
    console.error('Passkey verification failed:', error)
    return NextResponse.json({ error: 'Verification failed' }, { status: 400 })
  }

  return NextResponse.json({ verified: false }, { status: 400 })
}
