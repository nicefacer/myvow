/**
 * Add-ons (plan task C1; decision D12, amendment M8).
 *
 * The owner's words: "buyer must use add ons to add more of what they want be
 * done on a task that is already started. seller decide if they will do the
 * add on free or paid."
 *
 * This is the preventive half of the whole refund design, and the reason the
 * policy can deny a claim fairly. Section 5 of the refund policy gives nothing
 * back where the work was completed to the instructions and the buyer then
 * wanted more -- which is only just if there is somewhere else for that want
 * to go. This is that somewhere.
 *
 * Four moves, and the fairness of each is the point:
 *
 *   ask      the buyer, on work that is still running. Not afterwards: an
 *            add-on extends a job in progress, and a finished job is a new
 *            purchase.
 *   answer   the seller, and they may DECLINE. Declining is not a shortfall --
 *            they are not refusing what was agreed, they are refusing what was
 *            not -- and the test for that is written down, because a declined
 *            add-on turning into a quality claim is the obvious way to abuse
 *            this.
 *   accept   the buyer, for free work; for priced work, paying the quote is
 *            the acceptance.
 *   withdraw the buyer, while nobody has answered.
 *
 * The money is deliberately not new. A priced add-on is a ServiceQuote of kind
 * ADD_ON -- the same machinery that already turns a coach's bespoke figure
 * into a checkout, an escrow, a release, and if it goes wrong a claim and a
 * refund on the Friday run. Nothing here moves money itself.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { RefundSurface } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { adapterFor } from '@/lib/disputes/surfaces'
import { notifyUser } from '@/lib/notifications/emit'

const TEXT_MIN = 10
const TEXT_MAX = 2_000

/** Where work happens over time, and so where there is something to extend. */
export const ADD_ON_SURFACES: readonly RefundSurface[] = ['ESCROW', 'COACH_ORDER']

export class AddOnRefused extends Error {
  readonly status: number
  readonly code:
    | 'NOT_FOUND'
    | 'NOT_YOURS'
    | 'WRONG_SURFACE'
    | 'NOT_RUNNING'
    | 'BAD_TEXT'
    | 'WRONG_STATE'
    | 'BAD_PRICE'

  constructor(code: AddOnRefused['code'], status: number, message: string) {
    super(message)
    this.name = 'AddOnRefused'
    this.code = code
    this.status = status
  }
}

function checkText(text: string, what: string): string {
  const trimmed = text.trim()
  if (trimmed.length < TEXT_MIN || trimmed.length > TEXT_MAX) {
    throw new AddOnRefused(
      'BAD_TEXT',
      400,
      `${what} between ${TEXT_MIN} and ${TEXT_MAX} characters. Being specific here is what stops this ` +
        'turning into a disagreement later.'
    )
  }
  return trimmed
}

/**
 * The buyer asks for more.
 *
 * Only on work that is still running, and only by the buyer who bought it. A
 * job that is finished and accepted is not extended, it is bought again --
 * otherwise "add-on" becomes a way to reopen settled work at a price the
 * seller has to argue about.
 */
export async function askForAddOn(input: {
  parentSurface: RefundSurface
  parentSurfaceId: string
  buyerUserId: string
  request: string
  now?: Date
}): Promise<{ addOnId: string }> {
  const now = input.now ?? new Date()
  const request = checkText(input.request, 'Say what you would like added, in')
  if (!ADD_ON_SURFACES.includes(input.parentSurface)) {
    throw new AddOnRefused(
      'WRONG_SURFACE',
      409,
      'Add-ons are for work that is under way -- a session or a service order. A course or a shop item ' +
        'is bought finished, so there is nothing to add to.'
    )
  }

  const facts = await adapterFor(input.parentSurface).facts(input.parentSurfaceId, now)
  if (!facts) throw new AddOnRefused('NOT_FOUND', 404, 'That purchase is not on your account.')
  if (facts.buyerUserId !== input.buyerUserId) {
    throw new AddOnRefused('NOT_YOURS', 404, 'That purchase is not on your account.')
  }
  if (!facts.sellerUserId) {
    throw new AddOnRefused('WRONG_SURFACE', 409, 'There is no seller on this purchase to ask.')
  }
  // The same window a claim uses: while the work is live, the money is still
  // MyVow's, and the two of them are still working together.
  if (!facts.claimable && facts.disputedAt === null) {
    throw new AddOnRefused(
      'NOT_RUNNING',
      409,
      'This job is not running any more, so there is nothing to add to it. Buying the extra work on its ' +
        'own is the way to do it now.'
    )
  }

  const row = await prisma.addOnRequest.create({
    data: {
      parentSurface: input.parentSurface,
      parentSurfaceId: input.parentSurfaceId,
      buyerUserId: input.buyerUserId,
      sellerUserId: facts.sellerUserId,
      encryptedRequest: encryptToBytes(request),
      keyVersion: PHI_KEY_VERSION,
      askedAt: now,
    },
    select: { id: true },
  })

  await notifyUser(facts.sellerUserId, {
    category: 'earnings',
    severity: 'ACTION',
    title: 'A client has asked for more work',
    message:
      'A client has asked for something beyond what you agreed on a job in progress. You decide: do it ' +
      'at no charge, name a price for it, or say no. Saying no is not a failure to deliver -- what you ' +
      'agreed is what you agreed, and this is outside it.',
    area: 'earnings',
  })
  console.info('[addons] a buyer asked for an add-on', { addOnId: row.id, surface: input.parentSurface })
  return { addOnId: row.id }
}

/**
 * The seller answers: free, priced, or no.
 *
 * `priceCents` turns this into a quote the buyer pays through the ordinary
 * checkout; omitting it with `free` does the work at no charge; `decline` ends
 * it. One answer only -- a seller who could keep re-pricing could wear a buyer
 * down, which is the same reason a dispute allows one counter-offer.
 */
export async function answerAddOn(input: {
  addOnId: string
  sellerUserId: string
  decision: 'free' | 'priced' | 'decline'
  reply: string
  priceCents?: number
  currency?: string
  now?: Date
}): Promise<{ status: 'OFFERED_FREE' | 'QUOTED' | 'DECLINED'; quoteId?: string }> {
  const now = input.now ?? new Date()
  const reply = checkText(input.reply, 'Say what you will do, or why not, in')
  const addOn = await prisma.addOnRequest.findUnique({
    where: { id: input.addOnId },
    select: { id: true, status: true, sellerUserId: true, buyerUserId: true, parentSurface: true, parentSurfaceId: true },
  })
  if (!addOn || addOn.sellerUserId !== input.sellerUserId) {
    throw new AddOnRefused('NOT_YOURS', 404, 'That request is not one of yours.')
  }
  if (addOn.status !== 'ASKED') {
    throw new AddOnRefused('WRONG_STATE', 409, 'You have already answered this request.')
  }

  if (input.decision === 'priced') {
    const price = input.priceCents ?? 0
    if (!Number.isInteger(price) || price <= 0) {
      throw new AddOnRefused('BAD_PRICE', 400, 'Name a price in whole cents, or do it at no charge.')
    }
  }

  const status = input.decision === 'free' ? 'OFFERED_FREE' : input.decision === 'priced' ? 'QUOTED' : 'DECLINED'
  const claimed = await prisma.addOnRequest.updateMany({
    where: { id: addOn.id, status: 'ASKED' },
    data: {
      status,
      encryptedReply: encryptToBytes(reply),
      keyVersion: PHI_KEY_VERSION,
      answeredAt: now,
      freeAgreed: input.decision === 'free',
      ...(input.decision === 'decline' ? { settledAt: now } : {}),
    },
  })
  if (claimed.count === 0) {
    throw new AddOnRefused('WRONG_STATE', 409, 'You have already answered this request.')
  }

  await notifyUser(addOn.buyerUserId, {
    category: 'billing',
    severity: input.decision === 'decline' ? 'INFO' : 'ACTION',
    title:
      input.decision === 'decline'
        ? 'Your coach cannot take on the extra work'
        : input.decision === 'free'
          ? 'Your coach will do the extra work at no charge'
          : 'Your coach has priced the extra work',
    message:
      input.decision === 'decline'
        ? 'Your coach has said no to the extra you asked for. What you agreed at the start still stands, ' +
          'and they are still delivering that.'
        : input.decision === 'free'
          ? 'Your coach will do what you asked at no extra cost. Accept it and they will get on with it.'
          : 'Your coach has named a price for the extra work. Accepting it buys the add-on on the same ' +
            'terms as the original job, including its refund rules.',
    area: 'bookings',
  })

  console.info('[addons] a seller answered an add-on request', { addOnId: addOn.id, status })
  return { status }
}

/** Ties a priced answer to the quote that carries its figure. */
export async function recordAddOnQuote(addOnId: string, quoteId: string): Promise<void> {
  await prisma.serviceQuote.update({ where: { id: quoteId }, data: { addOnRequestId: addOnId } })
}

/** The buyer accepts free work, or withdraws a request nobody has answered. */
export async function decideAddOn(input: {
  addOnId: string
  buyerUserId: string
  decision: 'accept' | 'decline' | 'withdraw'
  now?: Date
}): Promise<{ status: 'AGREED' | 'DECLINED' | 'WITHDRAWN' }> {
  const now = input.now ?? new Date()
  const addOn = await prisma.addOnRequest.findUnique({
    where: { id: input.addOnId },
    select: { id: true, status: true, buyerUserId: true, sellerUserId: true, freeAgreed: true },
  })
  if (!addOn || addOn.buyerUserId !== input.buyerUserId) {
    throw new AddOnRefused('NOT_YOURS', 404, 'That request is not one of yours.')
  }

  if (input.decision === 'withdraw') {
    const moved = await prisma.addOnRequest.updateMany({
      where: { id: addOn.id, status: 'ASKED' },
      data: { status: 'WITHDRAWN', settledAt: now },
    })
    if (moved.count === 0) {
      throw new AddOnRefused('WRONG_STATE', 409, 'This request has already been answered.')
    }
    return { status: 'WITHDRAWN' }
  }

  // Only free work is accepted here. A priced add-on is accepted by PAYING
  // for it, down the ordinary quote checkout, so that the money and the
  // agreement are the same act and neither can exist without the other.
  if (addOn.status !== 'OFFERED_FREE') {
    throw new AddOnRefused(
      'WRONG_STATE',
      409,
      addOn.status === 'QUOTED'
        ? 'This add-on has a price on it: accepting it means paying for it, which is done from the offer.'
        : 'There is nothing to accept on this request.'
    )
  }

  const to = input.decision === 'accept' ? 'AGREED' : 'DECLINED'
  const moved = await prisma.addOnRequest.updateMany({
    where: { id: addOn.id, status: 'OFFERED_FREE' },
    data: { status: to, settledAt: now },
  })
  if (moved.count === 0) throw new AddOnRefused('WRONG_STATE', 409, 'This request has already been settled.')

  await notifyUser(addOn.sellerUserId, {
    category: 'earnings',
    severity: 'INFO',
    title: to === 'AGREED' ? 'Your client accepted the free add-on' : 'Your client turned down the add-on',
    message:
      to === 'AGREED'
        ? 'The extra work you offered at no charge was accepted. It is part of the job now.'
        : 'The client decided against the extra work. What you agreed at the start is unchanged.',
    area: 'earnings',
  })
  return { status: to }
}

/** Marks a priced add-on agreed once its quote has been paid for. */
export async function markAddOnPaid(quoteId: string, now: Date = new Date()): Promise<void> {
  const quote = await prisma.serviceQuote.findUnique({
    where: { id: quoteId },
    select: { addOnRequestId: true },
  })
  if (!quote?.addOnRequestId) return
  await prisma.addOnRequest.updateMany({
    where: { id: quote.addOnRequestId, status: 'QUOTED' },
    data: { status: 'AGREED', settledAt: now },
  })
}

export type AddOnView = {
  id: string
  parentSurface: RefundSurface
  parentSurfaceId: string
  status: string
  request: string
  reply: string | null
  freeAgreed: boolean
  priceCents: number | null
  askedAt: Date
  answeredAt: Date | null
}

/** Every add-on on a job, for whichever of the two parties is asking. */
export async function listAddOns(input: {
  parentSurface: RefundSurface
  parentSurfaceId: string
  viewerUserId: string
}): Promise<AddOnView[]> {
  const rows = await prisma.addOnRequest.findMany({
    where: {
      parentSurface: input.parentSurface,
      parentSurfaceId: input.parentSurfaceId,
      OR: [{ buyerUserId: input.viewerUserId }, { sellerUserId: input.viewerUserId }],
    },
    orderBy: { askedAt: 'asc' },
    select: {
      id: true,
      parentSurface: true,
      parentSurfaceId: true,
      status: true,
      encryptedRequest: true,
      encryptedReply: true,
      freeAgreed: true,
      askedAt: true,
      answeredAt: true,
      quote: { select: { amountCents: true } },
    },
  })
  return rows.map((r) => ({
    id: r.id,
    parentSurface: r.parentSurface,
    parentSurfaceId: r.parentSurfaceId,
    status: r.status,
    request: open(r.encryptedRequest),
    reply: r.encryptedReply ? open(r.encryptedReply) : null,
    freeAgreed: r.freeAgreed,
    priceCents: r.quote?.amountCents ?? null,
    askedAt: r.askedAt,
    answeredAt: r.answeredAt,
  }))
}

function open(sealed: Uint8Array): string {
  try {
    return decryptFromBytes(Buffer.from(sealed))
  } catch {
    return '(this could not be decrypted)'
  }
}
