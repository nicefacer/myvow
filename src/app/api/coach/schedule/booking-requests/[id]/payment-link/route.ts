/**
 * Slice 20b: the coach sends the booker an external payment link as a normal
 * chat message in their 1:1 conversation (kind TEXT, no new message kind). The
 * conversation is the shared pair-locked get-or-create, which refuses a blocked
 * pair (404, no oracle).
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getOrCreateDirectConversation } from '@/lib/chat/direct'
import { handle, requireCoach, limitWrites, parseBody, HttpError } from '@/lib/coach/booking-http'

export const dynamic = 'force-dynamic'

/**
 * The link is REQUIRED, and has to be written as a required schema rather than
 * as `optionalHttpUrl` plus a refinement that demands a non-empty string.
 *
 * Under zod 4 an ABSENT key skips the outer `.refine()` altogether, so a body
 * of `{}` parsed clean and the booker was sent a chat message reading
 * "Payment link: undefined". `{ url: undefined }` was rejected, which is what
 * made it look like it worked. Keeps the protocol check that `optionalHttpUrl`
 * applies, so javascript: and data: are still 400.
 */
const bodySchema = z.object({
  url: z
    .string({ message: 'A payment link is required.' })
    .trim()
    .min(1, 'A payment link is required.')
    .max(500)
    .refine(
      (v) => {
        try {
          const u = new URL(v)
          return u.protocol === 'http:' || u.protocol === 'https:'
        } catch {
          return false
        }
      },
      { message: 'Must be an http(s) URL.' }
    ),
})

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const actor = await requireCoach()
    limitWrites(actor, 'coach-payment-link', 20)
    const { url } = await parseBody(req, bodySchema)

    // Owner-scoped: another coach's request id is a 404.
    const request = await prisma.bookingRequest.findFirst({
      where: { id, coachUserId: actor.userId },
      select: { clientUserId: true, status: true },
    })
    if (!request) throw new HttpError(404, 'Not found.')
    if (request.status === 'DECLINED' || request.status === 'WITHDRAWN') {
      throw new HttpError(409, 'This request is closed.')
    }

    const conversationId = await getOrCreateDirectConversation(actor.userId, request.clientUserId)
    const now = new Date()
    // Same Message shape as POST /api/conversations/[id]/messages (kind TEXT).
    await prisma.$transaction([
      prisma.message.create({
        data: { conversationId, senderId: actor.userId, kind: 'TEXT', body: `Payment link: ${url}` },
        select: { id: true },
      }),
      prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: now } }),
      prisma.conversationParticipant.update({
        where: { conversationId_userId: { conversationId, userId: actor.userId } },
        data: { lastReadAt: now },
      }),
    ])
    return NextResponse.json({ sent: true, conversationId })
  })
}
