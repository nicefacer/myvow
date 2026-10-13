/**
 * POST /api/coach/offers -- a coach sends a priced offer into one of her chat
 * threads (spec 4.5, slice 22b-2).
 *
 * The order of checks is the point of this route:
 *  1. Signed in (401) and rate-limited.
 *  2. The coach can actually be paid (403) -- checked at COMPOSE time so a
 *     buyer never sees an offer that cannot be charged.
 *  3. The body is valid, and PRODUCT_LINK is refused (400) until Slice 22c
 *     builds the product checkout its acceptance depends on.
 *  4. The thread is a 1:1 she is in (404 otherwise, never 403).
 *  5. No block in either direction (404, as the chat route answers a block,
 *     so a block is not an oracle).
 *  6. The offer text is screened -- advisory only, never refused on.
 *  7. The offer and its OFFER message are written in one transaction.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { createOffer, OFFER_SENDABLE_KINDS } from '@/lib/coach-offers/offers'
import { offerEligibility, NOT_PAYABLE_MESSAGE } from '@/lib/coach-offers/eligibility'
import { moderateCoachOffer } from '@/lib/ai/agents'
import { isBlockedEither } from '@/lib/social/block'
import { notify } from '@/lib/notifications/notify'

export const dynamic = 'force-dynamic'

const PRODUCT_LINK_REFUSAL =
  'Product-link offers are not available yet. Send a custom session or a bundle instead.'

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const offerSchema = z.object({
  conversationId: z.string().trim().min(1).max(64),
  kind: z
    .string()
    .default('CUSTOM_SESSION')
    .superRefine((value, ctx) => {
      if (value === 'PRODUCT_LINK') {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: PRODUCT_LINK_REFUSAL })
      } else if (!(OFFER_SENDABLE_KINDS as readonly string[]).includes(value)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Choose a custom session or a bundle.' })
      }
    })
    .transform((value) => value as (typeof OFFER_SENDABLE_KINDS)[number]),
  title: z.string().trim().min(3).max(150),
  description: optionalText(2000),
  amountCents: z.number().int().min(0).max(10_000_000),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Currency must be a three-letter code.')
    .default('USD')
    .transform((value) => value.toUpperCase()),
  includedDeliverables: z.string().trim().min(20).max(4000),
  exclusions: z.string().trim().min(10).max(4000),
  durationLabel: optionalText(60),
  deliveryDays: z.number().int().min(1).max(365).nullish().transform((value) => value ?? null),
  expiresInDays: z.number().int().min(1).max(60).default(14),
})

/** Best-effort notice to the buyer. Never throws: the offer is already written. */
async function tellBuyer(buyerUserId: string, handle: string) {
  try {
    await notify({
      userId: buyerUserId,
      category: 'chat',
      title: 'Your coach sent you an offer',
      message: 'Open the conversation to read it and accept or decline.',
      link: `/meet-your-coach/${encodeURIComponent(handle)}`,
    })
  } catch {
    console.warn('[coach-offers] buyer notification failed')
  }
}

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-offers', 20)

    const eligibility = await offerEligibility(actor.userId)
    if (!eligibility.ok) {
      throw new HttpError(
        403,
        eligibility.reason === 'NO_PROFILE' ? 'You do not have a coach storefront yet.' : NOT_PAYABLE_MESSAGE
      )
    }

    const data = await parseBody(req, offerSchema)

    // A 1:1 thread she is in. A group chat, or a thread she is not part of, is
    // as good as nonexistent: 404.
    const thread = await prisma.conversation.findFirst({
      where: {
        id: data.conversationId,
        groupId: null,
        participants: { some: { userId: actor.userId } },
      },
      select: { participants: { select: { userId: true } } },
    })
    const others = thread?.participants.filter((p) => p.userId !== actor.userId) ?? []
    if (!thread || thread.participants.length !== 2 || others.length !== 1) {
      throw new HttpError(404, 'Conversation not found.')
    }
    const buyerUserId = others[0].userId

    // Before ANY write, in both directions, and the same answer as a missing
    // thread: a block must not be an oracle.
    if (await isBlockedEither(actor.userId, buyerUserId)) {
      throw new HttpError(404, 'Conversation not found.')
    }

    // ServiceQuote is keyed on the pseudonymous subject token, never a user id.
    const buyer = await prisma.user.findUnique({ where: { id: buyerUserId }, select: { subjectId: true } })
    if (!buyer?.subjectId) throw new HttpError(404, 'Conversation not found.')

    // Advisory only: recorded for an admin, never a reason to refuse the send.
    const moderation = await moderateCoachOffer({
      title: data.title,
      details: [data.description ?? '', data.includedDeliverables, data.exclusions].join('\n\n'),
    })

    const created = await createOffer({
      counselorId: eligibility.counselorId,
      subjectId: buyer.subjectId,
      conversationId: data.conversationId,
      senderUserId: actor.userId,
      kind: data.kind,
      title: data.title,
      description: data.description,
      amountCents: data.amountCents,
      currency: data.currency,
      includedDeliverables: data.includedDeliverables,
      exclusions: data.exclusions,
      durationLabel: data.durationLabel,
      deliveryDays: data.deliveryDays,
      expiresInDays: data.expiresInDays,
      moderationFlag: moderation.flagged ? (moderation.reason ?? 'Flagged by the moderation agent.') : null,
    })
    if (!created) throw new HttpError(404, 'Conversation not found.')

    await tellBuyer(buyerUserId, eligibility.handle)
    return NextResponse.json({ id: created.id, messageId: created.messageId }, { status: 201 })
  })
}
