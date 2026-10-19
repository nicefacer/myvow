/**
 * @jest-environment node
 */

/**
 * The Stripe webhook is the only caller of recordChargeback, so this pins the
 * path that matters: a charge.dispute.created event reaches it with the
 * payment intent, charge, amount and dispute id Stripe sent (whether Stripe
 * expanded those objects or sent bare ids), and an unmatched dispute is still
 * loud. Nothing else in the route handles disputes.
 */
export {}

const recordChargeback = jest.fn()
const reverseChargeback = jest.fn()
const constructEvent = jest.fn()

jest.mock('stripe', () => jest.fn().mockImplementation(() => ({ webhooks: { constructEvent: (...a: unknown[]) => constructEvent(...a) } })))
jest.mock('@/lib/money/chargeback', () => ({
  recordChargeback: (...a: unknown[]) => recordChargeback(...a),
  reverseChargeback: (...a: unknown[]) => reverseChargeback(...a),
}))
jest.mock('@/lib/prisma', () => ({ prisma: {} }))
jest.mock('@/lib/escrow/ledger', () => ({ transitionEscrow: jest.fn() }))
jest.mock('@/lib/escrow/connect-sync', () => ({ syncConnectAccountState: jest.fn() }))
jest.mock('@/lib/escrow/processor-fee', () => ({ recordProcessorFeeQuietly: jest.fn() }))
jest.mock('@/lib/escrow/stripe-gateway', () => ({ stripeGateway: {} }))
jest.mock('@/lib/pricing/retainer-ledger', () => ({ openRetainerPeriod: jest.fn() }))
jest.mock('@/lib/stripe-checkout', () => ({ dispatchCheckoutCompleted: jest.fn(), settleListingFee: jest.fn() }))
jest.mock('@/lib/course-builder/sales', () => ({ markSalePaid: jest.fn(), markSaleExpired: jest.fn() }))
jest.mock('@/lib/coach-products/orders', () => ({ markOrderPaid: jest.fn(), markOrderExpired: jest.fn() }))
jest.mock('@/lib/ai-subscription', () => ({ markAiSubscriptionPastDue: jest.fn(), downgradeAiSubscriptionToFree: jest.fn() }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { POST } = require('@/app/api/webhooks/stripe/route') as typeof import('@/app/api/webhooks/stripe/route')
/* eslint-enable @typescript-eslint/no-require-imports */

function post() {
  return POST({ text: async () => '{}', headers: { get: () => 'sig' } } as never)
}

function disputeEvent(dispute: Record<string, unknown>) {
  constructEvent.mockReturnValue({ type: 'charge.dispute.created', data: { object: dispute } })
}

beforeEach(() => {
  recordChargeback.mockReset()
  reverseChargeback.mockReset()
  constructEvent.mockReset()
})

describe('charge.dispute.created', () => {
  it('hands the dispute to recordChargeback with bare ids', async () => {
    recordChargeback.mockResolvedValue({ matched: 'shop' })
    disputeEvent({ id: 'dp_1', amount: 5000, charge: 'ch_1', payment_intent: 'pi_1' })
    const res = await post()
    expect(res.status).toBe(200)
    expect(recordChargeback).toHaveBeenCalledWith({ paymentIntentId: 'pi_1', chargeId: 'ch_1', amountCents: 5000, disputeId: 'dp_1' })
  })

  it('reads the ids out of expanded objects too, and a missing payment intent as null', async () => {
    recordChargeback.mockResolvedValue({ matched: 'escrow' })
    disputeEvent({ id: 'dp_2', amount: 1200, charge: { id: 'ch_2' }, payment_intent: null })
    await post()
    expect(recordChargeback).toHaveBeenCalledWith({ paymentIntentId: null, chargeId: 'ch_2', amountCents: 1200, disputeId: 'dp_2' })
  })

  it('warns about a dispute that matches nothing, and stays quiet when it matches', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      recordChargeback.mockResolvedValue({ matched: null })
      disputeEvent({ id: 'dp_3', amount: 100, charge: 'ch_3', payment_intent: 'pi_3' })
      await post()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('chargeback with no matching'), 'dp_3')

      warn.mockClear()
      recordChargeback.mockResolvedValue({ matched: 'platform' })
      disputeEvent({ id: 'dp_4', amount: 100, charge: 'ch_4', payment_intent: 'pi_4' })
      await post()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })
})

describe('charge.dispute.closed', () => {
  function closedEvent(dispute: Record<string, unknown>) {
    constructEvent.mockReturnValue({ type: 'charge.dispute.closed', data: { object: dispute } })
  }

  it('gives the debit back when the platform won', async () => {
    reverseChargeback.mockResolvedValue({ reversed: 1 })
    closedEvent({ id: 'dp_won', status: 'won', amount: 5000, charge: 'ch_1', payment_intent: 'pi_1' })
    const res = await post()
    expect(res.status).toBe(200)
    expect(reverseChargeback).toHaveBeenCalledWith({ disputeId: 'dp_won' })
  })

  it.each(['lost', 'warning_closed', 'charge_refunded'])('changes no money when the dispute closed as %s', async (status) => {
    closedEvent({ id: 'dp_x', status, amount: 5000, charge: 'ch_1', payment_intent: 'pi_1' })
    const res = await post()
    expect(res.status).toBe(200)
    expect(reverseChargeback).not.toHaveBeenCalled()
  })
})
