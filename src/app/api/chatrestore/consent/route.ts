import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { recordPlatformConsent } from '@/lib/consent'
import { rateLimit } from '@/lib/rate-limit'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'

/**
 * Records acknowledgement of the AI companion disclosure.
 *
 * Takes no body. The subject comes from the session and the document from the
 * ledger, so there is nothing here a client could assert about what it agreed
 * to.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const user = await prisma.user.findUnique({
    where: { email },
    select: { subjectId: true },
  })
  if (!user?.subjectId)
    return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const limited = rateLimit({ key: `consent:${user.subjectId}`, limit: 5, windowMs: 60_000 })
  if (!limited.success)
    return NextResponse.json({ error: 'Too many attempts. Give it a moment.' }, { status: 429 })

  try {
    await recordPlatformConsent({
      subjectId: user.subjectId,
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
    })
  } catch (err) {
    // The partial unique index makes a double-submit a no-op rather than a
    // second row in a table nobody can clean up afterwards.
    const duplicate =
      err instanceof Error &&
      (err.message.includes('Unique constraint') || (err as { code?: string }).code === 'P2002')
    if (!duplicate) throw err
  }

  return NextResponse.json({ ok: true })
}
