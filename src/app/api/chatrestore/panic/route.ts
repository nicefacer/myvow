import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { suspendConversations, recordPanicEvent } from '@/lib/panic'

/**
 * Fire-and-forget. The client has already swapped to the decoy view before
 * this is called, so nothing the user sees depends on the response -- which is
 * the only way the sub-50ms swap is real.
 *
 * Always answers { ok: true }, including when the caller turns out to be
 * signed out. A panic control that returns an error status would show a
 * failure banner on the screen the user just fled to.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return NextResponse.json({ ok: true })

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!user) return NextResponse.json({ ok: true })

  let conversationId: string | undefined
  try {
    const body = await req.json()
    conversationId = typeof body?.conversationId === 'string' ? body.conversationId : undefined
  } catch {
    conversationId = undefined
  }

  const suspended = await suspendConversations(user.id, conversationId)
  await recordPanicEvent(user.id, suspended)

  return NextResponse.json({ ok: true })
}
