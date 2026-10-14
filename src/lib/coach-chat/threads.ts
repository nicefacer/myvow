/**
 * The storefront chatbox's data layer.
 *
 * A storefront enquiry is an ordinary 1:1 Conversation between the visitor and
 * the coach, so it lands in the coach's existing messages inbox rather than in
 * a second messaging system. The get-or-create is the shared pair-locked one in
 * src/lib/chat/direct.ts, so a double-click cannot open two threads.
 *
 * THIS MODULE IS A DATA LAYER AND DOES NOT ENFORCE BLOCKS OR SIGN-IN. Both are
 * the route's job (src/app/api/coach/chat/[handle]/route.ts), which refuses a
 * blocked pair in either direction BEFORE calling anything here that writes.
 * Do not call openThread or postMessage from a new caller without doing the
 * same. (getOrCreateDirectConversation re-checks the block as a backstop, which
 * is why a raced block surfaces from openThread as null rather than a thread.)
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { DirectConversationError, getOrCreateDirectConversation } from '@/lib/chat/direct'
import { HttpError } from '@/lib/course-builder/http'
import { recordThreadTiming } from '@/lib/presence/response-time'
import { offerCardSelect, toOfferView } from '@/lib/coach-offers/offers'

/** A coach as a visitor can reach her: published, or she does not exist. */
export type StorefrontCoach = { userId: string; handle: string }

/**
 * Resolves a storefront handle to its coach. An unpublished profile is as good
 * as nonexistent to a visitor, so both are null.
 */
export async function findPublishedCoach(handle: string): Promise<StorefrontCoach | null> {
  const profile = await prisma.coachProfile.findFirst({
    where: { handle, isPublished: true },
    select: { userId: true, handle: true },
  })
  return profile
}

/**
 * The existing 1:1 thread between a visitor and a coach, or null. Read-only.
 * Mirrors the shape getOrCreateDirectConversation matches: no group, exactly
 * these two participants.
 */
export async function findThread(buyerUserId: string, coachUserId: string): Promise<string | null> {
  // A user paired with herself has no thread; without this the two `some`
  // clauses below would match any thread she is in.
  if (buyerUserId === coachUserId) return null
  const existing = await prisma.conversation.findFirst({
    where: {
      groupId: null,
      AND: [
        { participants: { some: { userId: buyerUserId } } },
        { participants: { some: { userId: coachUserId } } },
      ],
      participants: { every: { userId: { in: [buyerUserId, coachUserId] } } },
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  return existing?.id ?? null
}

/**
 * Finds or creates the thread between the visitor and the coach behind
 * `coachHandle`. Null when the handle does not resolve to a PUBLISHED coach
 * (the route turns that into a 404), or when a block appeared between the
 * route's check and this call.
 */
export async function openThread(
  buyerUserId: string,
  coachHandle: string
): Promise<{ conversationId: string } | null> {
  const coach = await findPublishedCoach(coachHandle)
  if (!coach) return null
  try {
    return { conversationId: await getOrCreateDirectConversation(buyerUserId, coach.userId) }
  } catch (err) {
    // A raced block (404) is as good as no coach. A self-thread (400) is a
    // caller bug (the route refuses it first); surface it as the HttpError that
    // handle() maps, since handle() does not know DirectConversationError and
    // would turn it into a 500.
    if (err instanceof DirectConversationError) {
      if (err.status === 404) return null
      throw new HttpError(err.status, err.message)
    }
    throw err
  }
}

/**
 * Whether this user is a coach, for response-time purposes: she owns a
 * PUBLISHED CoachProfile. The ONE definition of "the coach side of a thread",
 * used by postMessage and by the inbox reply route.
 *
 * Published, not merely present: every approved coach is auto-given a DRAFT
 * profile (slice 22a), so a bare "has a profile" test would class a coach who
 * enquires on ANOTHER coach's storefront as the coach side. Her enquiry would
 * then never stamp firstInboundAt, and because both stamps are write-once that
 * thread would be permanently unmeasurable. A draft profile is not a public
 * storefront, so its owner is a buyer here. It degrades harmlessly otherwise --
 * in a thread between two non-coaches nothing ever stamps a reply, and
 * coachResponseMinutes only reads threads a coach takes part in.
 */
export async function ownsCoachProfile(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  const profile = await tx.coachProfile.findFirst({
    where: { userId, isPublished: true },
    select: { id: true },
  })
  return profile !== null
}

/**
 * Writes one message into a thread and keeps the thread's bookkeeping honest.
 * Null when the sender is not a participant -- the route's 404, so another
 * person's thread is indistinguishable from one that does not exist.
 *
 * The message, the lastMessageAt bump and the response-time stamp share ONE
 * transaction: a message can never be recorded without its timing.
 */
export async function postMessage(input: {
  conversationId: string
  senderUserId: string
  body: string
}): Promise<{ id: string } | null> {
  const { conversationId, senderUserId, body } = input
  return prisma.$transaction(async (tx) => {
    const member = await tx.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId: senderUserId } },
      select: { id: true },
    })
    if (!member) return null

    // THE rule, shared with POST /api/coach/messages: the sender is "the coach"
    // when she owns a CoachProfile. One definition in both places, so a reply
    // is stamped the same way whichever door it came through.
    const senderIsCoach = await ownsCoachProfile(tx, senderUserId)

    const now = new Date()
    const message = await tx.message.create({
      data: { conversationId, senderId: senderUserId, body },
      select: { id: true },
    })
    await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: now } })
    await tx.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId: senderUserId } },
      data: { lastReadAt: now },
    })
    await recordThreadTiming(tx, conversationId, senderIsCoach, now)
    return message
  })
}

/**
 * A thread's NEWEST `take` messages, returned oldest first. Null when the
 * viewer is not a participant, for the same reason postMessage is.
 *
 * The query is DESCENDING and the return is ASCENDING on purpose. The storefront
 * reuses whatever 1:1 thread already exists, so it can pass `take` messages; an
 * ascending query would then return the OLDEST `take` and every later reply
 * would be invisible, silently. Take the newest, then reverse so the chatbox
 * (which renders in array order) still reads top to bottom. Do not "simplify"
 * this back to a single ascending query.
 */
export async function listThreadMessages(conversationId: string, viewerUserId: string, take = 100) {
  const member = await prisma.conversationParticipant.findUnique({
    where: { conversationId_userId: { conversationId, userId: viewerUserId } },
    select: { id: true },
  })
  if (!member) return null
  const newestFirst = await prisma.message.findMany({
    where: { conversationId },
    // id breaks a createdAt tie so the page boundary is deterministic.
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    select: {
      id: true,
      body: true,
      kind: true,
      senderId: true,
      createdAt: true,
      readAt: true,
      // An OFFER message carries its card. Only what the card renders --
      // never contentHash, subjectId or counselorId.
      offerId: true,
      offer: { select: offerCardSelect },
    },
  })
  const now = new Date()
  return newestFirst
    .reverse()
    .map((message) => ({ ...message, offer: message.offer ? toOfferView(message.offer, now) : null }))
}
