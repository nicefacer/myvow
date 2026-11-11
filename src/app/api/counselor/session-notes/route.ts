import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { listForCounselor } from '@/lib/counselor/session-notes'

export const dynamic = 'force-dynamic'

/**
 * GET /api/counselor/session-notes -- released notes across your caseload.
 *
 * Metadata only: period, risk tier and when it was released. The body is
 * fetched one note at a time from the [id] route, which is what records the
 * read. Listing a queue must not log reads of everything in it, or the log
 * stops meaning "somebody opened this".
 */

/** The Counselor the signed-in user acts as, or null. */
async function actingCounselor(): Promise<{ id: string } | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return null
  const counselor = await prisma.counselor.findUnique({
    where: { userId: user.id },
    select: { id: true },
  })
  return counselor ? { id: counselor.id } : null
}

export async function GET() {
  const actor = await actingCounselor()
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const notes = await listForCounselor(actor.id)
  return NextResponse.json({ notes })
}
