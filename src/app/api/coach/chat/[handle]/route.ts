/**
 * The storefront chatbox API.
 *
 * Registration before contact is mandatory, and it is enforced HERE: every
 * handler starts with requireActor(), which answers 401 for a signed-out
 * caller. There is deliberately no guest path and no email-capture fallback --
 * hiding the button in the UI would not be a guard at all.
 *
 * Block is enforced here too, in both directions, before any write. The thread
 * repository (src/lib/coach-chat/threads.ts) is a data layer and does not do it.
 *
 * An unpublished or unknown coach is a 404 everywhere: to a visitor she does
 * not exist.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { findPublishedCoach, findThread, listThreadMessages, openThread, postMessage } from '@/lib/coach-chat/threads'
import { isBlockedEither } from '@/lib/social/block'
import { isUserOnline } from '@/lib/presence/presence'
import { notify } from '@/lib/notifications/notify'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ handle: string }> }

const sendSchema = z.object({ body: z.string().trim().min(1).max(5000) })

async function requireCoach(ctx: Ctx) {
  const { handle: coachHandle } = await ctx.params
  const coach = await findPublishedCoach(coachHandle)
  if (!coach) throw new HttpError(404, 'Coach not found.')
  return coach
}

/** Best-effort notice to the coach's inbox. Never throws: the message is already written. */
async function tellCoach(coachUserId: string) {
  try {
    await notify({
      userId: coachUserId,
      category: 'chat',
      title: 'New message from your storefront',
      message: 'Someone wrote to you from your storefront.',
      link: '/coach/provider-dashboard/messages',
    })
  } catch {
    console.warn('[coach-chat] coach notification failed')
  }
}

export async function GET(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    const coach = await requireCoach(ctx)

    // A blocked pair cannot re-read the thread either, in both directions. 404,
    // not 403, to match GET /api/conversations/[id]/messages: a block must not
    // be an oracle for "this person blocked me".
    if (await isBlockedEither(actor.userId, coach.userId)) {
      throw new HttpError(404, 'Coach not found.')
    }

    const [conversationId, coachOnline] = await Promise.all([
      findThread(actor.userId, coach.userId),
      isUserOnline(coach.userId),
    ])
    // No thread yet is a normal state for a visitor who has not written, not an error.
    if (!conversationId) {
      return NextResponse.json({ conversationId: null, messages: [], coachOnline })
    }
    const messages = (await listThreadMessages(conversationId, actor.userId)) ?? []
    return NextResponse.json({ conversationId, messages, coachOnline })
  })
}

export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-chat', 30)
    const coach = await requireCoach(ctx)
    const { body } = await parseBody(req, sendSchema)

    // A coach has no thread with herself; she answers from her inbox.
    if (coach.userId === actor.userId) {
      throw new HttpError(400, 'You cannot message yourself. Reply from your inbox.')
    }
    // Before ANY write, and in both directions. The same 404 and message as
    // GET and the unknown-handle path, so the write path is not an oracle for
    // a block either.
    if (await isBlockedEither(actor.userId, coach.userId)) {
      throw new HttpError(404, 'Coach not found.')
    }

    const thread = await openThread(actor.userId, coach.handle)
    if (!thread) throw new HttpError(404, 'Coach not found.')
    const message = await postMessage({
      conversationId: thread.conversationId,
      senderUserId: actor.userId,
      body,
    })
    if (!message) throw new HttpError(404, 'Conversation not found.')

    await tellCoach(coach.userId)
    return NextResponse.json({ conversationId: thread.conversationId, message }, { status: 201 })
  })
}
