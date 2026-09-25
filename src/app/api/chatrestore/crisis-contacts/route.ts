import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { crisisContactsForUser } from '@/lib/church/crisis-contacts'

export const dynamic = 'force-dynamic'

/**
 * GET /api/chatrestore/crisis-contacts
 *
 * The crisis contacts of the churches the signed-in member belongs to, for the
 * crisis screen to show beside the national hotlines. The member fetches their
 * own churches' care lines; nothing here reports back to a church, so a church
 * never learns the member opened this. Fails soft: an empty list on any problem,
 * because the national hotlines are the screen's guarantee and are always shown
 * regardless of this.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ contacts: [] })

  try {
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { id: true },
    })
    if (!user) return NextResponse.json({ contacts: [] })
    return NextResponse.json({ contacts: await crisisContactsForUser(user.id) })
  } catch (err) {
    console.error('[crisis-contacts] lookup failed', err)
    return NextResponse.json({ contacts: [] })
  }
}
