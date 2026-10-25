/**
 * The emails a dispute sends (plan task B3, amendment M4).
 *
 * The owner's fourth surface, and the one with a fairness argument behind it:
 * both sides are on a 48-hour clock, and a deadline that passes in silence
 * decides the money. Somebody who was never told has not been given a chance
 * to answer, so every state change tells whoever now has to act, and says what
 * happens if they do nothing.
 *
 * Built on the existing notification emitter, which delivers in-app and by
 * email and NEVER throws into its caller: the money event has already
 * happened, and failing a settlement because a notice could not be written
 * would be worse than a missing notice.
 *
 * Two rules about what goes in them:
 *
 *   PERCENTAGES AND AMOUNTS, YES. A notice that says "your coach has made an
 *   offer" without the figure sends somebody hunting for it, and the clock is
 *   running. The figure is the point.
 *
 *   NOTHING ABOUT THE COUNSELING. These go out as email, which leaves MyVow's
 *   control; the claim statements stay inside the app. A notice names a figure,
 *   a deadline and a link, never what the sessions were about.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { notifyAdmins, notifyUser } from '@/lib/notifications/emit'

const pct = (bps: number) => `${Number.isInteger(bps / 100) ? bps / 100 : (bps / 100).toFixed(2)}%`
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

/** A deadline in words, in the reader's own terms rather than a timestamp. */
function by(deadline: Date): string {
  return deadline.toLocaleString('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
    timeZoneName: 'short',
  })
}

/** A claim has been filed: the seller has 48 hours and their money is held. */
export async function tellSellerClaimFiled(input: {
  sellerUserId: string | null
  requestedBps: number
  replyDueAt: Date
}): Promise<void> {
  await notifyUser(input.sellerUserId, {
    category: 'earnings',
    severity: 'ACTION',
    title: 'A client has raised a claim on a session',
    message:
      `A client has asked for ${pct(input.requestedBps)} of a session fee back, and that payment is held ` +
      `while the two of you settle it. Answer by ${by(input.replyDueAt)}: you can accept their figure, or ` +
      'make one offer of your own inside the policy band. If the deadline passes with no answer, the claim ' +
      'goes to a member of MyVow staff to decide, which is slower for both of you and takes the choice out ' +
      'of your hands.',
    area: 'earnings',
  })
}

/** The seller accepted the buyer's figure: it is settled and queued. */
export async function tellBuyerSellerAccepted(input: {
  buyerUserId: string | null
  refundBps: number
  refundCents: number
  dueRunAt: Date
}): Promise<void> {
  await notifyUser(input.buyerUserId, {
    category: 'billing',
    severity: 'INFO',
    title: 'Your coach accepted your claim',
    message:
      `Your coach agreed to refund ${pct(input.refundBps)}, which is ${money(input.refundCents)}. ` +
      `Refunds are sent once a week, so it goes out in the run on ${by(input.dueRunAt)} and then takes ` +
      'five to ten business days to reach your card, depending on your bank.',
    area: 'bookings',
  })
}

/** The seller countered: the buyer now has their own 48 hours. */
export async function tellBuyerCounterOffer(input: {
  buyerUserId: string | null
  requestedBps: number
  counterOfferBps: number
  decisionDueAt: Date
}): Promise<void> {
  await notifyUser(input.buyerUserId, {
    category: 'billing',
    severity: 'ACTION',
    title: 'Your coach has made an offer on your claim',
    message:
      `You asked for ${pct(input.requestedBps)} back and your coach has offered ${pct(input.counterOfferBps)}, ` +
      `with their account of the work. Accept or reject it by ${by(input.decisionDueAt)}. Accepting settles ` +
      'it between the two of you and the money is sent in the next weekly run. Rejecting sends it to a ' +
      'member of MyVow staff, who decides it on the evidence -- as does letting the deadline pass, so ' +
      'answering is better than waiting either way.',
    area: 'bookings',
  })
}

/** The buyer accepted: tell the seller what they keep. */
export async function tellSellerBuyerAccepted(input: {
  sellerUserId: string | null
  refundBps: number
}): Promise<void> {
  await notifyUser(input.sellerUserId, {
    category: 'earnings',
    severity: 'INFO',
    title: 'Your offer was accepted and the claim is closed',
    message:
      `The client accepted ${pct(input.refundBps)}, so you keep ${pct(10_000 - input.refundBps)} of the fee. ` +
      'The refund is sent in the next weekly run and your share follows the ordinary release path. ' +
      'Nobody at MyVow had to decide it, which is how this is meant to work.',
    area: 'earnings',
  })
}

/** Somebody rejected, or a deadline passed: it is a reviewer's now. */
export async function tellBothEscalated(input: {
  buyerUserId: string | null
  sellerUserId: string | null
  reason: 'rejected' | 'seller-silent' | 'buyer-silent'
}): Promise<void> {
  const why =
    input.reason === 'rejected'
      ? 'The offer was rejected, so a member of MyVow staff will decide it.'
      : input.reason === 'seller-silent'
        ? 'The coach did not answer within 48 hours, so a member of MyVow staff will decide it.'
        : 'The offer was not answered within 48 hours, so a member of MyVow staff will decide it.'
  const shared =
    ' They read both accounts and the evidence of the work, and nothing else: how either of you has ' +
    'behaved is handled separately and cannot change the figure. The payment stays held until they decide.'

  await notifyUser(input.buyerUserId, {
    category: 'billing',
    severity: 'INFO',
    title: 'Your claim has gone to MyVow',
    message: why + shared,
    area: 'bookings',
  })
  await notifyUser(input.sellerUserId, {
    category: 'earnings',
    severity: 'INFO',
    title: 'A claim on your work has gone to MyVow',
    message: why + shared,
    area: 'earnings',
  })
  await notifyAdmins({
    severity: 'ACTION',
    title: 'A dispute claim needs a decision',
    message:
      'A claim the two parties could not settle is waiting in the disputes queue. The band binds the ' +
      'decision, and every resolution names the person who made it.',
    link: '/admin/disputes',
  })
}

/** The buyer dropped it. */
export async function tellSellerWithdrawn(input: { sellerUserId: string | null }): Promise<void> {
  await notifyUser(input.sellerUserId, {
    category: 'earnings',
    severity: 'INFO',
    title: 'A claim on your work was withdrawn',
    message:
      'The client has withdrawn their claim, so the session goes back on the ordinary release path and ' +
      'your share is released when its window ends. Nothing is held against you.',
    area: 'earnings',
  })
}

/** A refund has actually gone out, in a Friday run. */
export async function tellPartiesRefundSent(input: {
  buyerUserId: string | null
  sellerUserId: string | null
  refundCents: number
}): Promise<void> {
  await notifyUser(input.buyerUserId, {
    category: 'billing',
    severity: 'INFO',
    title: 'Your refund has been sent',
    message:
      `${money(input.refundCents)} has been refunded to the card you paid with. It takes five to ten ` +
      'business days to appear, depending on your bank.',
    area: 'bookings',
  })
  await notifyUser(input.sellerUserId, {
    category: 'earnings',
    severity: 'INFO',
    title: 'A refund you agreed has been sent',
    message:
      `The refund of ${money(input.refundCents)} the two of you agreed has gone out in this week's run, and ` +
      'the matching amount has come off your balance. The claim is closed.',
    area: 'earnings',
  })
}

/** A new message in a claim thread, for whoever did not write it. */
export async function tellOtherPartyOfMessage(input: {
  recipientUserId: string | null
  fromRole: 'BUYER' | 'SELLER' | 'ADMIN'
}): Promise<void> {
  const from =
    input.fromRole === 'BUYER' ? 'The client' : input.fromRole === 'SELLER' ? 'Your coach' : 'MyVow'
  await notifyUser(input.recipientUserId, {
    category: input.fromRole === 'SELLER' ? 'billing' : 'earnings',
    severity: 'INFO',
    title: 'A new message on a claim',
    message: `${from} has replied on the claim. Open it to read and answer; the deadline has not changed.`,
    area: input.fromRole === 'SELLER' ? 'bookings' : 'earnings',
  })
}
