/**
 * The refund phase of the Friday run (money-safety core, decision D5): money
 * owed back to buyers is settled BEFORE any seller is paid, so a payout can
 * never spend money a refund is about to claim.
 *
 * This was a seam returning 0 while the money safety core shipped, because the
 * refund paths were all administrator-triggered and immediate, so nothing was
 * waiting for a Friday. Plan task A2 filled it: the queue is
 * src/lib/money/refund-queue.ts and this is the wiring that gives it the real
 * surface refund paths. The ordering guarantee is unchanged and still pinned by
 * __tests__/money-friday-run.integration.test.ts: this completes, or throws and
 * pays nobody, before runFridaySettlement transfers anything.
 *
 * Each sender is the surface's OWN refund function, not a reimplementation:
 * refundEscrow with its split and processor-fee rules, refundLine for a shop
 * line, refundSale for a course, refundOrder for a coach order. Every one of
 * them already takes the money back off the seller, records its own status, and
 * returns its refunded state rather than refunding twice.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { settleRefunds as settleQueuedRefunds, type RefundSenders } from '@/lib/money/refund-queue'

/**
 * The live senders. Built lazily, one dynamic import per surface, so that
 * loading this module does not pull Stripe into every caller -- and so a run
 * with nothing due costs nothing.
 */
export function liveRefundSenders(now: Date): RefundSenders {
  return {
    async escrow({ escrowId, refundBps }) {
      const [{ refundEscrow }, { stripeGateway }] = await Promise.all([
        import('@/lib/escrow/ledger'),
        import('@/lib/escrow/stripe-gateway'),
      ])
      await refundEscrow({
        escrowId,
        refundBps,
        // The decision was taken by the parties or by a named administrator and
        // is recorded on the claim; the run is only the hand that sends it.
        action: refundBps >= 10_000 ? 'DISPUTE_RESOLVED_FULL' : 'DISPUTE_RESOLVED_PARTIAL',
        actorClass: 'SYSTEM',
        gateway: stripeGateway,
      })
      // refundEscrow records the gateway reference on the escrow itself.
      return { ref: null }
    },
    async shopItem({ orderItemId }) {
      const { refundLine, liveRefundStripe } = await import('@/lib/shop/admin-orders')
      await refundLine(orderItemId, await liveRefundStripe(), now)
      return { ref: null }
    },
    async courseSale({ saleId }) {
      const { refundSale, liveStripe } = await import('@/lib/course-builder/sales')
      // The actor is the system because the decision is already made and
      // recorded; refundSale only checks that the caller is allowed to refund.
      await refundSale({ userId: 'system:friday-run', role: 'ADMIN' } as never, saleId, await liveStripe(), now)
      return { ref: null }
    },
    async coachOrder({ orderId, refundBps }) {
      const { refundOrder, refundOrderPartially, liveStripe } = await import('@/lib/coach-products/orders')
      const stripe = await liveStripe()
      // A gig is attended work, so the band applies to it and most settlements
      // are partial: the coach keeps their share and the order stays payable
      // for it. Only a forfeiture or an unattended job refunds the whole.
      if (refundBps >= 10_000) await refundOrder(orderId, stripe, now)
      else await refundOrderPartially(orderId, refundBps, stripe, now)
      return { ref: null }
    },
  }
}

/** Settles every refund queued for this run and returns how many were settled. */
export async function settleRefunds(now: Date, senders?: RefundSenders): Promise<number> {
  return settleQueuedRefunds(now, senders ?? liveRefundSenders(now))
}
