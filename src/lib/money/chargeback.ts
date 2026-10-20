/**
 * Chargebacks on every surface (spec A2, Review Focus 4).
 *
 * The owner's rule is the whole design: WHOEVER THE MONEY CAME FROM BEARS THE
 * CHARGEBACK. A card dispute against a seller's sale (a shop line, a course, a
 * coach product order) is a negative CHARGEBACK entry on that seller's wallet,
 * applied in full even past zero and repaid by their next earnings -- the same
 * way a refund of released money already works (reverseEarning). A dispute
 * against a MyVow sale (physical goods, subscriptions, passes) is MyVow's and
 * writes no seller entry. This is consistent with refunds, which also take back
 * only what the seller was credited and leave the platform's take and fees to
 * MyVow.
 *
 * What a seller bears is what they were credited for the sale:
 *   - shop: the product price of each of their lines, less what was already
 *     refunded on the line;
 *   - course / coach product: the share the wallet was credited, less any
 *     refund reversal already taken (or, for a sale not yet released, the share
 *     it is going to be credited, so the later release nets to nothing instead
 *     of paying out a disputed sale). A refunded sale owes nothing more.
 * and, when the dispute is for less than the charge, in the same proportion.
 *
 * A refund and a chargeback are one transaction and are debited ONCE, whichever
 * comes first. Everything that decides the amount is read inside the
 * transaction that takes the wallet lock and writes, so a refund committing in
 * between is seen; and the refund paths (reverseEarning, refundLine) look at
 * the disputedSaleRef this writes under the same lock, so a refund after the
 * chargeback takes only what the chargeback has not.
 *
 * Idempotent per dispute, by the ledger's unique index on (sourceRef, kind)
 * with sourceRef "chargeback:<disputeId>" -- nothing here guards a replay by
 * hand. A shop order with several sold lines needs one entry per line, so those
 * (and only those) append ":<orderItemId>"; that is decided by the order's
 * lines, which never change after payment, so a replay always derives the same
 * references.
 *
 * When the platform WINS the dispute the card network returns the money, so
 * reverseChargeback gives each debit back as a CHARGEBACK_REVERSAL keyed
 * "chargeback-reversal:..." on the same index. A lost dispute needs nothing: the
 * debit stands.
 *
 * WHEN: recordChargeback runs on charge.dispute.funds_withdrawn (money has left)
 * and reverseChargeback on charge.dispute.funds_reinstated / closed when won --
 * not on "created", which moves no money (an inquiry never does, and one that
 * escalates keeps its dispute id and sends funds_withdrawn). A sale refunded
 * before it was released also gives its debit back (wallet.ts), through the
 * same one-reversal-per-debit key, so no combination of those reverses twice.
 *
 * COUNSELING ESCROW keeps its own state machine, and a chargeback on one is the
 * only case where what has to happen depends on the state the money is in:
 *   - RELEASED or PARTIALLY_REFUNDED: the counselor has been credited
 *     SESSION_EARNING in this same ledger, so they bear the chargeback exactly
 *     as every other seller does, and the escrow moves to CHARGED_BACK as it
 *     always has.
 *   - HELD or DISPUTED: nothing has been credited, so there is nothing to
 *     debit -- but the money has left MyVow and the escrow would otherwise
 *     auto-release to the counselor on schedule, paying out a sale the card
 *     network has already taken back. So it is FROZEN: moved to DISPUTED with
 *     autoReleaseAt cleared, which is the freeze the client's own claim route
 *     uses, and which the release cron and the complete route both respect
 *     (shouldAutoRelease only releases a HELD escrow). The freeze is also
 *     RECORDED on the row -- chargebackAt and the dispute id -- which is what
 *     makes it more than a status a client's own claim also sets: the two
 *     money-movers refuse a marked escrow outright (EscrowChargedBackError),
 *     /admin/disputes shows the marker to whoever is deciding, and the card
 *     network's own later outcome finds the escrow by the dispute.
 *
 *     The frozen escrow is NOT an administrator's decision to make. Nobody
 *     should be paid: the buyer has their money from the network and the
 *     counselor was credited nothing. It is the network that decides, through
 *     unfreezeEscrowForWonChargeback (won: back to HELD and the ordinary
 *     release path, unless a claim of the client's own is open, which keeps it
 *     DISPUTED) and settleEscrowForLostChargeback (lost: CHARGED_BACK, which
 *     is terminal, and correctly so once no outcome can follow).
 * Before this, a HELD escrow matched nothing at all: it fell through the shop,
 * course and coach-product matchers, was logged as "no matching sale", wrote no
 * ledger row, and released to the counselor on time. Buyer refunded by the
 * network, counselor paid, nothing recorded -- which spec A2 forbids outright.
 *
 * charge.dispute.created is deliberately NOT given the freeze or the debit: it
 * moves no money (recordEscrowChargeback, which keeps its original three
 * states). An inquiry that escalates keeps its dispute id and sends
 * funds_withdrawn, which is where both now happen.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { isOpenClaim } from '@/lib/escrow/claims'
import { chargebackLossCents, disputeFeeCents, lossBorneBy } from '@/lib/money/chargeback-loss'
import { transitionEscrow } from '@/lib/escrow/ledger'
import { productPayoutCents } from '@/lib/coach-products/orders'
import { notifyUser } from '@/lib/notifications/emit'
import { giveBackChargebackDebits } from '@/lib/wallet/chargeback-reversal'
import { lockWallets, WALLET_TX_OPTIONS } from '@/lib/wallet/lock'
import type { EarningKind } from '@/lib/wallet/wallet'

export type ChargebackInput = {
  paymentIntentId: string | null
  chargeId: string | null
  amountCents: number
  disputeId: string
}

export type ChargebackSurface = 'escrow' | 'shop' | 'course' | 'coach-product' | 'platform'

/** What a seller is debited, and the sale and credit it is against. */
type Debit = {
  sellerUserId: string
  amountCents: number
  sourceRef: string
  /** The sale this is against: lets a refund of it see this debit. */
  disputedSaleRef: string
  /** The credit this cancels, if known: while it is still pending the debit matures with it. */
  maturesWith: Date | null
  note: string
}

/**
 * Which surface a payment belongs to, who must be locked, and how to work out
 * the debits. `plan` runs INSIDE the locking transaction.
 */
type Target = {
  surface: ChargebackSurface
  lockUserIds: string[]
  plan: (tx: Prisma.TransactionClient) => Promise<Debit[]>
}

/**
 * Escrow states charge.dispute.created acts on: money released, partly
 * returned, or already recorded as charged back. Unchanged, because "created"
 * moves no money and must not freeze or debit anything.
 */
const ESCROW_CREATED_STATES = ['RELEASED', 'PARTIALLY_REFUNDED', 'CHARGED_BACK'] as const

/**
 * Escrow states a chargeback that HAS taken the money acts on. The three above,
 * plus the two where the money is still MyVow's to stop: HELD (inside the
 * client's 72-hour window, waiting to auto-release) and DISPUTED (a claim is
 * being worked). Those two are frozen rather than debited -- see the header.
 * PENDING_PAYMENT is left out because no charge settled, and REFUNDED because
 * the client already has the money back and the counselor owes nothing more.
 */
const ESCROW_WITHDRAWN_STATES = ['HELD', 'DISPUTED', 'RELEASED', 'PARTIALLY_REFUNDED', 'CHARGED_BACK'] as const

/** Escrow states where the counselor has been credited, so they bear the chargeback. */
const ESCROW_PAID_STATES: readonly string[] = ESCROW_CREATED_STATES

/**
 * The one state the freeze leaves an escrow in, named once rather than spelled
 * out at each of the four places that read or write it. Both exits from the
 * freeze match on it, so an escrow a later outcome has already moved on is
 * never acted on twice.
 */
const ESCROW_FROZEN_STATE = 'DISPUTED' as const

const REFUNDED_OR_UNPAID = ['REFUNDED', 'CANCELLED', 'PENDING', 'EXPIRED']

function chargebackRef(disputeId: string): string {
  return `chargeback:${disputeId}`
}

const dollars = (cents: number) => `$${(Math.abs(cents) / 100).toFixed(2)}`

/**
 * Counseling escrow only: a released or partially refunded escrow moves to
 * CHARGED_BACK, exactly as it always has. This writes no seller entry, so it is
 * safe on charge.dispute.created, which moves no money by itself. The status
 * transition is a no-op when it already happened, so a replay changes nothing
 * and still reports the match.
 */
export async function recordEscrowChargeback(input: {
  paymentIntentId: string | null
  chargeId: string | null
}): Promise<{ matched: 'escrow' | null }> {
  const refs = [input.paymentIntentId, input.chargeId].filter((r): r is string => typeof r === 'string' && r.length > 0)
  if (refs.length === 0) return { matched: null }
  const escrow = await prisma.escrowTransaction.findFirst({
    where: { status: { in: [...ESCROW_CREATED_STATES] }, gatewayPaymentRef: { in: refs } },
    select: { id: true },
  })
  if (!escrow) return { matched: null }
  await transitionEscrow({ escrowId: escrow.id, to: 'CHARGED_BACK', action: 'CHARGEBACK_RECEIVED', actorClass: 'SYSTEM' })
  return { matched: 'escrow' }
}

/**
 * Money has left because of a dispute (charge.dispute.funds_withdrawn): put it
 * on whoever the money came from. `debited` is how many seller entries THIS
 * call wrote, so a caller can tell a first delivery from a replay.
 */
export async function recordChargeback(
  input: ChargebackInput,
  now: Date = new Date()
): Promise<{ matched: ChargebackSurface | null; debited: number }> {
  if (!input.disputeId) throw new Error('A chargeback needs the dispute it belongs to.')
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error(`A chargeback amount must be a positive whole number of cents (dispute ${input.disputeId}).`)
  }
  const refs = [input.paymentIntentId, input.chargeId].filter((r): r is string => typeof r === 'string' && r.length > 0)
  if (refs.length === 0) return { matched: null, debited: 0 }

  // What MyVow actually lost, and so what the seller bears (amendment M2):
  // the amount the network pulled plus the processor's dispute fee. Worked out
  // once, here, and divided between the parts of the order that caused it.
  const lossCents = chargebackLossCents(input.amountCents)

  // 1. Counseling escrow, matched on either reference. Its own state machine
  //    moves (or freezes) inside escrowTarget, before the wallet transaction
  //    below, because transitionEscrow opens a transaction of its own.
  let target: Target | null = await escrowTarget(refs, input, lossCents, now)

  if (!target) {
    // Shop orders, course sales and coach product orders are all keyed by the
    // payment intent only.
    const paymentIntentId = input.paymentIntentId
    if (!paymentIntentId) return { matched: null, debited: 0 }
    target =
      (await shopTarget(paymentIntentId, lossCents, input.disputeId)) ??
      (await courseTarget(paymentIntentId, lossCents, input.disputeId)) ??
      (await coachProductTarget(paymentIntentId, lossCents, input.disputeId))
  }
  if (!target) return { matched: null, debited: 0 }

  const debited = await prisma.$transaction(async (tx) => {
    await lockWallets(tx, target.lockUserIds)
    const planned = (await target.plan(tx)).filter((d) => d.amountCents > 0)
    if (planned.length === 0) return []
    // A replayed or concurrent delivery finds its own entries here (the lock
    // serialises them) and writes, and tells, nobody twice. The unique index on
    // (sourceRef, kind) is the backstop for anything this does not see.
    const have = await tx.shopSellerLedgerEntry.findMany({
      where: { kind: 'CHARGEBACK', sourceRef: { in: planned.map((d) => d.sourceRef) } },
      select: { sourceRef: true },
    })
    const done = new Set(have.map((h) => h.sourceRef))
    const fresh = planned.filter((d) => !done.has(d.sourceRef))
    if (fresh.length === 0) return []
    await tx.shopSellerLedgerEntry.createMany({
      data: fresh.map((d) => ({
        sellerUserId: d.sellerUserId,
        kind: 'CHARGEBACK' as const,
        amountCents: -d.amountCents,
        walletKind: 'FIAT' as const,
        sourceRef: d.sourceRef,
        disputedSaleRef: d.disputedSaleRef,
        note: d.note.slice(0, 300),
        // A debit of money still inside its clearing window matures with the
        // credit it cancels, so the two net to zero at once instead of leaving
        // a phantom negative balance beside a pending credit.
        availableAt: d.maturesWith && d.maturesWith > now ? d.maturesWith : now,
      })),
      skipDuplicates: true,
    })
    return fresh
  }, WALLET_TX_OPTIONS)

  console.info('[chargeback] recorded', {
    surface: target.surface,
    disputeId: input.disputeId,
    newDebits: debited.length,
  })
  await tellSellers(debited, 'debited')
  return { matched: target.surface, debited: debited.length }
}

/**
 * The platform won the dispute: the card network returned the money, so each
 * debit this dispute made is given back, to the same seller and for the same
 * amount, once. Safe to call for a dispute that debited nobody (a MyVow sale,
 * an escrow, one we never matched) and safe to replay.
 */
export async function reverseChargeback(
  input: { disputeId: string },
  now: Date = new Date()
): Promise<{ reversed: number }> {
  if (!input.disputeId) throw new Error('A chargeback reversal needs the dispute it belongs to.')
  const plainRef = chargebackRef(input.disputeId)
  // Exact, or this dispute's own ":<orderItemId>" suffix -- never a startsWith
  // on the bare id, which would also match "dp_10" when asked for "dp_1".
  const returned = await giveBackChargebackDebits(
    { OR: [{ sourceRef: plainRef }, { sourceRef: { startsWith: `${plainRef}:` } }] },
    now,
    'Card dispute won; the money taken for it is returned'
  )
  console.info('[chargeback] reversed after a won dispute', { disputeId: input.disputeId, newReversals: returned.length })
  await tellSellers(returned, 'returned')
  return { reversed: returned.length }
}

/**
 * Tell each seller what happened to their wallet. Best-effort and never
 * throws (notifyUser guarantees it): the ledger entry is already written. The
 * amount is in the notice to the seller and nowhere in a log line.
 */
async function tellSellers(entries: { sellerUserId: string; amountCents: number }[], what: 'debited' | 'returned'): Promise<void> {
  const bySeller = new Map<string, number>()
  for (const e of entries) bySeller.set(e.sellerUserId, (bySeller.get(e.sellerUserId) ?? 0) + e.amountCents)
  for (const [sellerUserId, cents] of bySeller) {
    if (what === 'debited') {
      await notifyUser(sellerUserId, {
        category: 'earnings',
        severity: 'ACTION',
        title: 'A card dispute took money from your wallet',
        message:
          `A buyer disputed a card payment for one of your sales, and ${dollars(cents)} was taken from your MyVow wallet. ` +
          `That is what the card network took back, which includes MyVow's commission and the processing fee, plus the ` +
          `${dollars(disputeFeeCents())} dispute fee the network charges on top -- the whole amount the dispute cost, which ` +
          'can be more than you earned on the sale. ' +
          'If that put your balance below zero, your next earnings repay it before anything can be withdrawn. ' +
          'If the dispute is decided in our favour, all of it is returned to you.',
        area: 'earnings',
      })
    } else {
      await notifyUser(sellerUserId, {
        category: 'earnings',
        severity: 'INFO',
        title: 'A card dispute was decided in your favour',
        message: `The dispute on one of your sales was won, and ${dollars(cents)} was returned to your MyVow wallet.`,
        area: 'earnings',
      })
    }
  }
}

/**
 * A counseling escrow, on charge.dispute.funds_withdrawn.
 *
 * Two jobs, and which one applies is decided by the state the money is in:
 *
 * FREEZE, for HELD and DISPUTED. Nothing has been credited, so nothing can be
 * debited; what matters is that the escrow must not go on to pay the counselor
 * for a charge the card network has already taken back. Moving it to DISPUTED
 * with autoReleaseAt cleared is the freeze the client's own claim route uses
 * (src/app/api/counseling/booking/[escrowId]/dispute/route.ts), and both
 * release paths respect it: the hourly cron selects HELD rows, and
 * shouldAutoRelease returns false for anything that is not HELD. A DISPUTED
 * escrow is already frozen -- only that claim route sets DISPUTED and it always
 * clears the window -- so transitionEscrow's no-op return is the right answer
 * for the STATUS; the marker is still written, on its own, by freezeEscrow.
 *
 * DEBIT, for RELEASED, PARTIALLY_REFUNDED and CHARGED_BACK. The counselor holds
 * a SESSION_EARNING credit in this same ledger, so they bear the chargeback on
 * exactly the terms every other surface uses: what the wallet was credited,
 * less any reversal already taken, in the proportion the dispute is for. An
 * escrow released before the wallet existed has no credit and is debited what
 * the gateway transferred instead, as a course sale paid by bank transfer is.
 *
 * The state move is attempted BEFORE the debit is planned. If the move throws
 * (an illegal edge, a concurrent change) nothing is debited and the webhook
 * retries, which is the safe way round: a frozen escrow with no debit is
 * recoverable, a debit against an escrow still free to release is not.
 */
async function escrowTarget(
  refs: string[],
  input: ChargebackInput,
  lossCents: number,
  now: Date
): Promise<Target | null> {
  const escrow = await prisma.escrowTransaction.findFirst({
    where: { status: { in: [...ESCROW_WITHDRAWN_STATES] }, gatewayPaymentRef: { in: refs } },
    select: {
      id: true,
      status: true,
      counselorId: true,
      grossAmountSourceCents: true,
      counselorTransferCents: true,
      refundedCents: true,
      autoReleaseAt: true,
      chargebackAt: true,
    },
  })
  if (!escrow) return null
  const saleRef = `escrow:${escrow.id}`
  const paid = ESCROW_PAID_STATES.includes(escrow.status)

  if (paid) {
    // Exactly as it always has, and a no-op on a replay.
    await transitionEscrow({ escrowId: escrow.id, to: 'CHARGED_BACK', action: 'CHARGEBACK_RECEIVED', actorClass: 'SYSTEM' })
  } else {
    await freezeEscrow(escrow, input.disputeId, now)
    return { surface: 'escrow', lockUserIds: [], plan: async () => [] }
  }

  const counselorUserId = await coachUserOf(escrow.counselorId, saleRef, input.disputeId)
  if (!counselorUserId) return { surface: 'escrow', lockUserIds: [], plan: async () => [] }

  return {
    surface: 'escrow',
    lockUserIds: [counselorUserId],
    plan: async (tx) => {
      // Re-read under the lock, as every other surface does: a refund of the
      // escrow committing in between is seen here.
      const current = await tx.escrowTransaction.findUniqueOrThrow({
        where: { id: escrow.id },
        select: { status: true, grossAmountSourceCents: true, refundedCents: true },
      })
      // The whole loss, because one counselor sold the session and MyVow was
      // debited for it once (amendment M2): the gross charge the network
      // pulled -- commission and processor fee included, neither of which the
      // counselor received -- plus the dispute fee. A session whose value has
      // already gone back to the client carries nothing, which is the only
      // guard kept from the proportional rule: a REFUNDED escrow never matches
      // here at all, and a PARTIALLY_REFUNDED one still holds what it holds.
      const unrefunded = Math.max(0, current.grossAmountSourceCents - current.refundedCents)
      const { weightCents, maturesWith } = await unrecovered(tx, saleRef, 'SESSION_EARNING', unrefunded, current.status)
      const [cents] = lossBorneBy([weightCents], lossCents, unrefunded)
      return debitFor(counselorUserId, saleRef, cents, maturesWith, input.disputeId, 'Card dispute on a counseling session')
    },
  }
}

/**
 * Freezes a counseling escrow whose money the card network has taken back
 * before anything was credited for it.
 *
 * Two writes, and both matter:
 *
 *   THE STATUS. DISPUTED with autoReleaseAt cleared, which is the freeze the
 *   client's own claim route uses and which both release paths respect (the
 *   hourly cron selects HELD rows; shouldAutoRelease returns false for
 *   anything that is not HELD).
 *
 *   THE MARKER. chargebackAt, the dispute, and the release window being
 *   cleared, so the freeze is a FACT ON THE ROW rather than an inference from
 *   a status that a client's own claim also sets. Three things need it: the
 *   refusal in releaseEscrow and refundEscrow, which is what stops an
 *   administrator resolving the claim at no refund and paying the counselor
 *   for money the network already took; /admin/disputes, so the person
 *   deciding can see it; and the network's own later outcome, which arrives
 *   knowing only the dispute id and has to find the escrow it froze.
 *
 * An escrow that is ALREADY DISPUTED -- the client filed a claim first -- is
 * the case that used to record nothing at all: transitionEscrow is a correct
 * no-op on it, so the marker is written on its own, conditionally. The status
 * is already the frozen one and autoReleaseAt is already null (only the claim
 * route sets DISPUTED and it always clears the window), so there is no state
 * to lose between the two statements.
 *
 * No ledger row belongs here: nothing was credited, so there is nothing to
 * take back. The marker, the audit trail and one loud log line are the record.
 */
async function freezeEscrow(
  escrow: { id: string; status: string; autoReleaseAt: Date | null; chargebackAt: Date | null },
  disputeId: string,
  now: Date
): Promise<void> {
  const marker = {
    autoReleaseAt: null,
    chargebackAt: now,
    chargebackDisputeId: disputeId,
    chargebackFrozenAutoReleaseAt: escrow.autoReleaseAt,
  }

  const moved = await transitionEscrow({
    escrowId: escrow.id,
    to: ESCROW_FROZEN_STATE,
    action: 'CHARGEBACK_RECEIVED',
    actorClass: 'SYSTEM',
    data: marker,
  })

  if (!moved) {
    // Already DISPUTED, so no status changed and the data block above was
    // never applied. A conditional claim, under READ COMMITTED: the source
    // status and "not already marked" are both in the WHERE, so a replayed
    // delivery and a concurrent one cannot overwrite the first dispute's
    // marker, and neither can resurrect a row a later outcome has moved on.
    const marked = await prisma.escrowTransaction.updateMany({
      where: { id: escrow.id, status: ESCROW_FROZEN_STATE, chargebackAt: null },
      data: marker,
    })
    if (marked.count === 0) {
      console.info('[chargeback] the escrow freeze was already recorded or the escrow has moved on', {
        escrowId: escrow.id,
        disputeId,
      })
    }
  }

  // Said once, loudly: money has left for a session nobody has been paid for,
  // and a person has to decide it.
  console.warn('[chargeback] a counseling escrow was frozen by a card dispute before it was released; it needs an administrator', {
    escrowId: escrow.id,
    disputeId,
    wasStatus: escrow.status,
  })
}

/**
 * The card network returned the money (charge.dispute.funds_reinstated with
 * status won, or closed as won): lift the freeze.
 *
 * The escrow goes back to HELD, not to a decision of its own, because HELD is
 * what it was: a session inside its client window, with nothing credited and
 * nothing refunded. From there the ordinary release path works again, which is
 * the whole reason the freeze is not CHARGED_BACK -- that state is terminal,
 * and a dispute MyVow WINS would otherwise leave a delivered session
 * permanently unpayable.
 *
 * The exception is an escrow the client ALSO filed a claim on. That escrow was
 * DISPUTED for the claim before the chargeback arrived and must stay DISPUTED
 * after it reverses: returning it to HELD would clobber a live claim and let
 * the window run out under a client who is still waiting on an answer. The
 * marker is how the two are told apart, and it is cleared either way -- the
 * chargeback is genuinely over, so the administrator deciding that claim may
 * move money again.
 *
 * Only ever acts on a frozen escrow (DISPUTED with this dispute's marker), so
 * a replay, an out-of-order delivery, and a win on a dispute already closed as
 * lost all change nothing and none of them throws.
 */
export async function unfreezeEscrowForWonChargeback(input: {
  disputeId: string
}): Promise<{ unfrozen: number; keptDisputed: number }> {
  if (!input.disputeId) throw new Error('Lifting a chargeback freeze needs the dispute it belongs to.')

  const frozen = await prisma.escrowTransaction.findMany({
    where: { chargebackDisputeId: input.disputeId, chargebackAt: { not: null }, status: ESCROW_FROZEN_STATE },
    select: { id: true, chargebackFrozenAutoReleaseAt: true, disputeClaim: { select: { status: true } } },
  })

  const cleared = {
    chargebackAt: null,
    chargebackDisputeId: null,
    chargebackFrozenAutoReleaseAt: null,
  }
  let unfrozen = 0
  let keptDisputed = 0

  for (const escrow of frozen) {
    if (isOpenClaim(escrow.disputeClaim)) {
      // Conditional on the marker still being this dispute's, so a concurrent
      // outcome cannot have the two of us clear it twice. autoReleaseAt is
      // deliberately NOT restored: it stays null because the escrow stays
      // DISPUTED, which is exactly the state the claim's own freeze put it in.
      const done = await prisma.escrowTransaction.updateMany({
        where: { id: escrow.id, chargebackDisputeId: input.disputeId },
        data: cleared,
      })
      if (done.count === 0) continue
      keptDisputed += 1
      console.info('[chargeback] a won dispute cleared the freeze, but the client claim keeps the escrow disputed', {
        escrowId: escrow.id,
        disputeId: input.disputeId,
      })
      continue
    }

    // transitionEscrow is itself the conditional claim: it matches on the
    // status it read and checks the count, so two deliveries of the same
    // outcome move it once and write one audit row.
    const moved = await transitionEscrow({
      escrowId: escrow.id,
      to: 'HELD',
      action: 'CHARGEBACK_REVERSED',
      actorClass: 'SYSTEM',
      data: { ...cleared, autoReleaseAt: escrow.chargebackFrozenAutoReleaseAt },
    })
    if (!moved) continue
    unfrozen += 1
  }

  console.info('[chargeback] a won dispute lifted the freeze on a counseling escrow', {
    disputeId: input.disputeId,
    unfrozen,
    keptDisputed,
  })
  return { unfrozen, keptDisputed }
}

/**
 * The dispute closed against MyVow (charge.dispute.closed with status lost):
 * the money is gone for good and there is nothing left to decide, so the
 * frozen escrow closes as CHARGED_BACK.
 *
 * This is the one moment CHARGED_BACK is the right answer for an escrow that
 * was never released, and its being terminal is now correct rather than a
 * trap: no outcome can follow a lost close. The marker stays on the row as the
 * record of which dispute took the money. A client claim is not consulted --
 * the money is gone whatever the claim says -- and the refusal in the two
 * money-movers keeps saying so if an administrator tries to decide it anyway.
 */
export async function settleEscrowForLostChargeback(input: {
  disputeId: string
}): Promise<{ chargedBack: number }> {
  if (!input.disputeId) throw new Error('Closing a chargeback freeze needs the dispute it belongs to.')

  const frozen = await prisma.escrowTransaction.findMany({
    where: { chargebackDisputeId: input.disputeId, chargebackAt: { not: null }, status: ESCROW_FROZEN_STATE },
    select: { id: true },
  })

  let chargedBack = 0
  for (const escrow of frozen) {
    const moved = await transitionEscrow({
      escrowId: escrow.id,
      to: 'CHARGED_BACK',
      action: 'CHARGEBACK_LOST',
      actorClass: 'SYSTEM',
    })
    if (moved) chargedBack += 1
  }

  if (chargedBack > 0) {
    console.warn('[chargeback] a lost dispute closed a frozen counseling escrow as charged back; the loss is MyVow\'s', {
      disputeId: input.disputeId,
      chargedBack,
    })
  }
  return { chargedBack }
}

/**
 * A shop order: the loss is divided between the lines that caused it, and each
 * seller is debited their lines' share. An order with no seller line is
 * MyVow's own sale ('platform').
 */
async function shopTarget(paymentIntentId: string, lossCents: number, disputeId: string): Promise<Target | null> {
  const order = await prisma.order.findFirst({
    where: { transactionId: paymentIntentId },
    select: { totalCents: true, taxCents: true, items: { select: { id: true, sellerUserId: true, unitPriceCents: true } } },
  })
  if (!order) return null
  // What the buyer paid, which is the most the network can have pulled and so
  // the ceiling on the loss. totalCents is PRE-TAX -- the schema spells it out,
  // "buyer pays = products + shipping + adminFee + processingFee + tax", and
  // markShopOrderPaid proves it by asserting both `amount_subtotal ===
  // totalCents` and `amount_total === totalCents + taxCents` against what
  // Stripe actually charged -- so the tax is added back here. Both columns are
  // nullable for orders priced before the integer-cents columns existed, and
  // lossBorneBy falls back to the lines when the charge comes out as 0.
  const chargedCents = (order.totalCents ?? 0) + (order.taxCents ?? 0)

  // Lines that were ever credited to a seller (the same test creditSales uses).
  const sold = order.items.filter((i) => i.sellerUserId !== null && i.unitPriceCents !== null)
  if (sold.length === 0) return { surface: 'platform', lockUserIds: [], plan: async () => [] }
  const soldIds = new Set(sold.map((i) => i.id))
  const allLineIds = order.items.map((i) => i.id)
  // One sold line keeps the plain reference. Several need one each; the lines
  // that decide this never change after payment, so a replay agrees.
  const refFor = (itemId: string) => (sold.length === 1 ? chargebackRef(disputeId) : `${chargebackRef(disputeId)}:${itemId}`)

  return {
    surface: 'shop',
    lockUserIds: sold.map((i) => i.sellerUserId as string),
    plan: async (tx) => {
      // Re-read under the lock: a refund of a line commits its refundedCents.
      //
      // EVERY line of the order, not only the sold ones. The loss is divided
      // by line value (amendment M2), and MyVow's own goods have to carry
      // their share of it or a seller would be charged for MyVow's lines. The
      // divisor being line value rather than what the buyer paid is what
      // charges each seller the commission, the processor fee and the tax
      // their own goods generated: those are loadings on the lines, and MyVow
      // was debited all of them.
      const lines = await tx.orderItem.findMany({
        where: { id: { in: allLineIds } },
        orderBy: { id: 'asc' },
        select: { id: true, sellerUserId: true, unitPriceCents: true, quantity: true, refundedCents: true },
      })
      const credits = await tx.shopSellerLedgerEntry.findMany({
        where: { kind: 'SALE', orderItemId: { in: [...soldIds] } },
        select: { orderItemId: true, availableAt: true },
      })
      const availableAtOf = new Map(credits.map((c) => [c.orderItemId, c.availableAt]))
      // Unrefunded value per line. A line already refunded weighs nothing, so
      // it bears nothing: the one guard kept from the proportional rule, and
      // it is about double recovery rather than about who bears the fee.
      // unitPriceCents is null for lines priced before the integer-cents
      // columns existed; those weigh nothing rather than NaN.
      const weights = lines.map((l) => Math.max(0, (l.unitPriceCents ?? 0) * l.quantity - l.refundedCents))
      const shares = lossBorneBy(weights, lossCents, chargedCents)
      return lines
        .map((l, k) => ({ line: l, cents: shares[k] }))
        .filter(({ line }) => soldIds.has(line.id))
        .map(({ line, cents }) => ({
          sellerUserId: line.sellerUserId as string,
          amountCents: cents,
          sourceRef: refFor(line.id),
          disputedSaleRef: `shop-item:${line.id}`,
          maturesWith: availableAtOf.get(line.id) ?? null,
          note: 'Card dispute on a shop sale',
        }))
    },
  }
}

/**
 * A course sale. What the coach bears is the share the wallet was credited
 * less any refund reversal already taken (paid out by bank transfer before the
 * wallet existed, that same amount left their account, so it is debited the
 * same way), or for a sale still waiting for its release the share it will be
 * credited, so that release nets out. A refunded sale already had its share
 * taken back.
 *
 * This does not reuse takeBackCoachShare (src/lib/course-builder/sales.ts),
 * which is a refund's reversal: it is private, writes EARNING_REVERSAL keyed by
 * the sale rather than the dispute, moves the whole share, reverses a Stripe
 * transfer, and does nothing for a sale that is not released yet. None of that
 * is what a chargeback wants.
 */
async function courseTarget(paymentIntentId: string, lossCents: number, disputeId: string): Promise<Target | null> {
  const found = await prisma.coachCourseSale.findUnique({
    where: { stripePaymentIntentId: paymentIntentId },
    select: { id: true, counselorId: true },
  })
  if (!found) return null
  const coachUserId = await coachUserOf(found.counselorId, `course-sale:${found.id}`, disputeId)
  if (!coachUserId) return { surface: 'course', lockUserIds: [], plan: async () => [] }
  const saleRef = `course-sale:${found.id}`

  return {
    surface: 'course',
    lockUserIds: [coachUserId],
    plan: async (tx) => {
      const sale = await tx.coachCourseSale.findUniqueOrThrow({
        where: { id: found.id },
        select: { status: true, grossCents: true },
      })
      // The whole loss (amendment M2): the gross the network pulled, MyVow's
      // commission included, plus the dispute fee. A sale whose value has
      // already gone back -- refunded, cancelled, never paid -- carries
      // nothing, so the coach is not charged twice for the same money.
      const { weightCents, maturesWith } = await unrecovered(tx, saleRef, 'COURSE_EARNING', sale.grossCents, sale.status)
      const [cents] = lossBorneBy([weightCents], lossCents, sale.grossCents)
      return debitFor(coachUserId, saleRef, cents, maturesWith, disputeId, 'Card dispute on a course sale')
    },
  }
}

/** A coach product order, on the same terms as a course sale. */
async function coachProductTarget(paymentIntentId: string, lossCents: number, disputeId: string): Promise<Target | null> {
  const found = await prisma.coachProductOrder.findUnique({
    where: { stripePaymentIntentId: paymentIntentId },
    select: { id: true, counselorId: true },
  })
  if (!found) return null
  const saleRef = `coach-order:${found.id}`
  const coachUserId = await coachUserOf(found.counselorId, saleRef, disputeId)
  if (!coachUserId) return { surface: 'coach-product', lockUserIds: [], plan: async () => [] }

  return {
    surface: 'coach-product',
    lockUserIds: [coachUserId],
    plan: async (tx) => {
      const order = await tx.coachProductOrder.findUniqueOrThrow({
        where: { id: found.id },
        select: { status: true, grossCents: true, taxCents: true },
      })
      // The whole loss (amendment M2). The buyer paid the price plus any tax
      // and MyVow was debited all of it, plus the dispute fee; a refunded or
      // unpaid order carries nothing.
      const gross = order.grossCents + order.taxCents
      const { weightCents, maturesWith } = await unrecovered(tx, saleRef, 'SERVICE_EARNING', gross, order.status)
      const [cents] = lossBorneBy([weightCents], lossCents, gross)
      return debitFor(coachUserId, saleRef, cents, maturesWith, disputeId, 'Card dispute on a service order')
    },
  }
}

async function coachUserOf(counselorId: string, saleRef: string, disputeId: string): Promise<string | null> {
  const counselor = await prisma.counselor.findUnique({ where: { id: counselorId }, select: { userId: true } })
  if (counselor?.userId) return counselor.userId
  // The sale is matched but there is no wallet to take it from. Loud, because
  // this is money MyVow is bearing that the owner's rule says is the coach's.
  console.error('[chargeback] the selling coach has no MyVow account to debit', { saleRef, disputeId })
  return null
}

/**
 * What the coach still owes back on a course or service sale, read from the
 * ledger under the lock: the credit the wallet holds less a refund reversal
 * already taken, so a refund that has half-run is seen whatever the sale's
 * status says. A sale paid by transfer before the wallet existed has no credit
 * and owes what was transferred; one not yet released owes the expected share.
 */
/**
 * How much of a sale's value has NOT already gone back, and when the credit a
 * debit would cancel matures.
 *
 * The weight decides whether this sale carries any of the loss at all, and it
 * is the one piece of the old proportional rule amendment M2 keeps. The reason
 * is double recovery, not who bears the fee: where the seller has already
 * given the sale's value back -- the sale is refunded or cancelled, or a
 * refund in flight has written its EARNING_REVERSAL even though the sale has
 * not flipped yet -- a chargeback that took them for it again would charge
 * them twice for one sale. The AMOUNT, when they do carry it, is MyVow's whole
 * loss and has nothing to do with what they were credited.
 *
 * The maturity exists so that a debit of money still inside its clearing
 * window is dated to mature with the credit it cancels, instead of leaving a
 * phantom negative available balance beside a pending credit. One function for
 * every earning kind the ledger holds -- a counseling session, a course sale, a
 * coach product order -- because the question is the same on each.
 */
async function unrecovered(
  tx: Prisma.TransactionClient,
  saleRef: string,
  creditKind: EarningKind,
  unrefundedCents: number,
  status: string
): Promise<{ weightCents: number; maturesWith: Date | null }> {
  if (REFUNDED_OR_UNPAID.includes(status) || unrefundedCents <= 0) {
    return { weightCents: 0, maturesWith: null }
  }
  const reversal = await tx.shopSellerLedgerEntry.findUnique({
    where: { sourceRef_kind: { sourceRef: saleRef, kind: 'EARNING_REVERSAL' } },
    select: { id: true },
  })
  if (reversal) return { weightCents: 0, maturesWith: null }
  const credit = await tx.shopSellerLedgerEntry.findUnique({
    where: { sourceRef_kind: { sourceRef: saleRef, kind: creditKind } },
    select: { availableAt: true },
  })
  return { weightCents: unrefundedCents, maturesWith: credit?.availableAt ?? null }
}

function debitFor(sellerUserId: string, saleRef: string, amountCents: number, maturesWith: Date | null, disputeId: string, note: string): Debit[] {
  return [{ sellerUserId, amountCents, sourceRef: chargebackRef(disputeId), disputedSaleRef: saleRef, maturesWith, note }]
}
