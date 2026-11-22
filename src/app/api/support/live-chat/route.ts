import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getUserPlan } from '@/lib/plans'
import { liveChatSessionFor, type LiveChatViewer } from '@/lib/chatwoot/live-chat'

/**
 * GET /api/support/live-chat
 *
 * Tells the Help Center and the dashboard Support pages whether this viewer
 * may open the Chatwoot live-chat widget, and if so hands over what the widget
 * needs: the instance origin, the website token and, for a signed-in member,
 * the identity with its server-computed HMAC (src/lib/chatwoot/identity.ts).
 *
 * The decision itself is src/lib/chatwoot/live-chat.ts. Never cached: the
 * answer depends on who is asking and on their current plan.
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  let viewer: LiveChatViewer | null = null

  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (email) {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, displayName: true },
    })
    if (user) {
      viewer = {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        plan: await getUserPlan(user.id),
      }
    }
  }

  return NextResponse.json(liveChatSessionFor(viewer), {
    headers: { 'cache-control': 'private, no-store' },
  })
}
