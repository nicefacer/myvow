/**
 * @jest-environment node
 */

/**
 * The Stripe webhook is the only caller of the chargeback code, so this pins
 * the path that matters. Money moves on the events that say money moved:
 *
 *   charge.dispute.funds_withdrawn  debits the seller (recordChargeback)
 *   charge.dispute.funds_reinstated gives it back, when the dispute was won
 *   charge.dispute.created          debits nobody: an inquiry (warning_*)
 *                                   moves no money, and an inquiry that
 *                                   escalates keeps its dispute id and sends
 *                                   funds_withdrawn, not a second created
 *   charge.dispute.closed           bookkeeping; won is a backstop reversal
 *
 * An event the endpoint is not subscribed to is never sent, so created logs
 * that a debit is expected to follow.
 */
export {}

const recordChargeback = jest.fn()
const reverseChargeback = jest.fn()
const recordEscrowChargeback = jest.fn()
const unfreezeEscrowForWonChargeback = jest.fn()
const settleEscrowForLostChargeback = jest.fn()
const constructEvent = jest.fn()

jest.mock('stripe', () => jest.fn().mockImplementation(() => ({ webhooks: { constructEvent: (...a: unknown[]) => constructEvent(...a) } })))
jest.mock('@/lib/money/chargeback', () => ({
  recordChargeback: (...a: unknown[]) => recordChargeback(...a),
  reverseChargeback: (...a: unknown[]) => reverseChargeback(...a),
  recordEscrowChargeback: (...a: unknown[]) => recordEscrowChargeback(...a),
  unfreezeEscrowForWonChargeback: (...a: unknown[]) => unfreezeEscrowForWonChargeback(...a),
  settleEscrowForLostChargeback: (...a: unknown[]) => settleEscrowForLostChargeback(...a),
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

function send(type: string, dispute: Record<string, unknown>) {
  constructEvent.mockReturnValue({ type, data: { object: dispute } })
}

const sent = (status: string, over: Record<string, unknown> = {}) => ({
  id: 'dp_1',
  status,
  amount: 5000,
  charge: 'ch_1',
  payment_intent: 'pi_1',
  ...over,
})

let info: jest.SpyInstance
let warn: jest.SpyInstance

beforeEach(() => {
  recordChargeback.mockReset().mockResolvedValue({ matched: 'shop', debited: 1 })
  reverseChargeback.mockReset().mockResolvedValue({ reversed: 1 })
  recordEscrowChargeback.mockReset().mockResolvedValue({ matched: null })
  unfreezeEscrowForWonChargeback.mockReset().mockResolvedValue({ unfrozen: 0, keptDisputed: 0 })
  settleEscrowForLostChargeback.mockReset().mockResolvedValue({ chargedBack: 0 })
  constructEvent.mockReset()
  info = jest.spyOn(console, 'info').mockImplementation(() => {})
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  info.mockRestore()
  warn.mockRestore()
})

const logged = (spy: jest.SpyInstance) => JSON.stringify(spy.mock.calls)

describe('charge.dispute.created', () => {
  it('debits nobody, whether it is a dispute or an inquiry', async () => {
    for (const status of ['needs_response', 'warning_needs_response']) {
      send('charge.dispute.created', sent(status))
      expect((await post()).status).toBe(200)
    }
    expect(recordChargeback).not.toHaveBeenCalled()
    expect(reverseChargeback).not.toHaveBeenCalled()
  })

  it('still moves a counseling escrow, exactly as before, with the ids Stripe sent', async () => {
    send('charge.dispute.created', sent('needs_response'))
    await post()
    expect(recordEscrowChargeback).toHaveBeenCalledWith({ paymentIntentId: 'pi_1', chargeId: 'ch_1' })

    recordEscrowChargeback.mockClear()
    send('charge.dispute.created', sent('needs_response', { charge: { id: 'ch_2' }, payment_intent: null }))
    await post()
    expect(recordEscrowChargeback).toHaveBeenCalledWith({ paymentIntentId: null, chargeId: 'ch_2' })
  })

  it('says a debit is expected from funds_withdrawn, so a missing subscription shows, with no amount', async () => {
    send('charge.dispute.created', sent('needs_response', { amount: 123456 }))
    await post()
    expect(logged(info)).toContain('charge.dispute.funds_withdrawn')
    expect(logged(info)).toContain('dp_1')
    expect(logged(info)).not.toMatch(/123456|1234\.56/)
  })
})

describe('charge.dispute.funds_withdrawn', () => {
  it('debits through recordChargeback with the ids, amount and dispute Stripe sent', async () => {
    send('charge.dispute.funds_withdrawn', sent('needs_response'))
    const res = await post()
    expect(res.status).toBe(200)
    expect(recordChargeback).toHaveBeenCalledWith({ paymentIntentId: 'pi_1', chargeId: 'ch_1', amountCents: 5000, disputeId: 'dp_1' })
  })

  it('reads the ids out of expanded objects too, and a missing payment intent as null', async () => {
    send('charge.dispute.funds_withdrawn', sent('needs_response', { id: 'dp_2', amount: 1200, charge: { id: 'ch_2' }, payment_intent: null }))
    await post()
    expect(recordChargeback).toHaveBeenCalledWith({ paymentIntentId: null, chargeId: 'ch_2', amountCents: 1200, disputeId: 'dp_2' })
  })

  it('debits an inquiry that escalated exactly once: same dispute id, no second created', async () => {
    // The sequence Stripe sends: created as an inquiry (no money), then the
    // same dispute turns into a chargeback in place and funds are withdrawn.
    send('charge.dispute.created', sent('warning_needs_response'))
    await post()
    expect(recordChargeback).not.toHaveBeenCalled()

    send('charge.dispute.funds_withdrawn', sent('needs_response'))
    await post()
    expect(recordChargeback).toHaveBeenCalledTimes(1)
    expect(recordChargeback).toHaveBeenCalledWith(expect.objectContaining({ disputeId: 'dp_1' }))
  })

  it('warns about money that left with no sale to explain it, and stays quiet for a match', async () => {
    recordChargeback.mockResolvedValue({ matched: null, debited: 0 })
    send('charge.dispute.funds_withdrawn', sent('needs_response', { id: 'dp_3' }))
    await post()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('chargeback with no matching'), 'dp_3')

    warn.mockClear()
    recordChargeback.mockResolvedValue({ matched: 'platform', debited: 0 })
    send('charge.dispute.funds_withdrawn', sent('needs_response', { id: 'dp_4' }))
    await post()
    expect(warn).not.toHaveBeenCalled()
  })

  it('keeps the amount out of the log', async () => {
    send('charge.dispute.funds_withdrawn', sent('needs_response', { amount: 987654 }))
    await post()
    expect(logged(info) + logged(warn)).not.toMatch(/987654|9876\.54/)
  })
})

describe('charge.dispute.funds_reinstated', () => {
  it('gives the debit back when the dispute was won', async () => {
    send('charge.dispute.funds_reinstated', sent('won'))
    const res = await post()
    expect(res.status).toBe(200)
    expect(reverseChargeback).toHaveBeenCalledWith({ disputeId: 'dp_1' })
  })

  it('does not give it back when the dispute was lost: funds reinstated on a partly refunded charge are not a win', async () => {
    send('charge.dispute.funds_reinstated', sent('lost'))
    await post()
    expect(reverseChargeback).not.toHaveBeenCalled()
  })

  // A counseling escrow frozen before release has no seller debit to give
  // back; what it needs is the freeze lifted, which is a separate call.
  it('also lifts the freeze on a counseling escrow when the dispute was won', async () => {
    send('charge.dispute.funds_reinstated', sent('won'))
    await post()
    expect(unfreezeEscrowForWonChargeback).toHaveBeenCalledWith({ disputeId: 'dp_1' })
  })

  it('leaves a frozen escrow frozen when the funds came back without a win', async () => {
    send('charge.dispute.funds_reinstated', sent('lost'))
    await post()
    expect(unfreezeEscrowForWonChargeback).not.toHaveBeenCalled()
  })
})

describe('charge.dispute.closed', () => {
  it('backs up funds_reinstated for a won dispute with the same reversal', async () => {
    send('charge.dispute.closed', sent('won'))
    await post()
    expect(reverseChargeback).toHaveBeenCalledWith({ disputeId: 'dp_1' })
  })

  it('is safe to run after funds_reinstated: both ask for the same reversal, which the ledger applies once', async () => {
    send('charge.dispute.funds_reinstated', sent('won'))
    await post()
    send('charge.dispute.closed', sent('won'))
    await post()
    expect(reverseChargeback.mock.calls).toEqual([[{ disputeId: 'dp_1' }], [{ disputeId: 'dp_1' }]])
  })

  it('records the debit when a lost dispute closes and funds_withdrawn was never seen, and says so', async () => {
    recordChargeback.mockResolvedValue({ matched: 'course', debited: 1 })
    send('charge.dispute.closed', sent('lost'))
    await post()
    expect(recordChargeback).toHaveBeenCalledWith({ paymentIntentId: 'pi_1', chargeId: 'ch_1', amountCents: 5000, disputeId: 'dp_1' })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('funds_withdrawn'), 'dp_1')
  })

  it('is quiet when a lost dispute closes and the debit was already recorded', async () => {
    recordChargeback.mockResolvedValue({ matched: 'course', debited: 0 })
    send('charge.dispute.closed', sent('lost'))
    await post()
    expect(warn).not.toHaveBeenCalled()
  })

  it('backs up funds_reinstated for the escrow freeze too', async () => {
    send('charge.dispute.closed', sent('won'))
    await post()
    expect(unfreezeEscrowForWonChargeback).toHaveBeenCalledWith({ disputeId: 'dp_1' })
  })

  /**
   * The only moment CHARGED_BACK is the right answer for an escrow frozen
   * before release: the money is gone for good and the dispute is over, so
   * being terminal is correct.
   */
  it('closes a frozen counseling escrow as charged back when the dispute is lost', async () => {
    send('charge.dispute.closed', sent('lost'))
    await post()
    expect(settleEscrowForLostChargeback).toHaveBeenCalledWith({ disputeId: 'dp_1' })
  })

  it('records the debit before closing the escrow, so a missed funds_withdrawn still lands', async () => {
    const order: string[] = []
    recordChargeback.mockImplementation(async () => {
      order.push('debit')
      return { matched: 'escrow', debited: 0 }
    })
    settleEscrowForLostChargeback.mockImplementation(async () => {
      order.push('close')
      return { chargedBack: 1 }
    })
    send('charge.dispute.closed', sent('lost'))
    await post()
    expect(order).toEqual(['debit', 'close'])
  })

  it.each(['warning_closed', 'charge_refunded', 'prevented'])('changes no money when the dispute closed as %s', async (status) => {
    send('charge.dispute.closed', sent(status))
    const res = await post()
    expect(res.status).toBe(200)
    expect(reverseChargeback).not.toHaveBeenCalled()
    expect(recordChargeback).not.toHaveBeenCalled()
    expect(unfreezeEscrowForWonChargeback).not.toHaveBeenCalled()
    expect(settleEscrowForLostChargeback).not.toHaveBeenCalled()
  })
})

/**
 * The documented subscription set must match the code.
 *
 * Stripe never sends an event an endpoint is not subscribed to, so the
 * checklist IS the feature here: when it named only charge.dispute.created the
 * whole chargeback path was inert in production -- no seller debited, and MyVow
 * silently bearing every loss spec A2 puts on the seller. Nothing could catch
 * that, because the code was right and only the instructions were wrong. This
 * reads the dispute events the route actually handles out of its source and
 * insists the pre-launch checklist names every one of them.
 */
describe('the pre-launch checklist and the route agree on the dispute events', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const fs = require('fs') as typeof import('fs')
  const path = require('path') as typeof import('path')
  /* eslint-enable @typescript-eslint/no-require-imports */
  const ROOT = path.resolve(__dirname, '..')

  it('names every charge.dispute.* event the webhook handles', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src', 'app', 'api', 'webhooks', 'stripe', 'route.ts'), 'utf8')
    const handled = [...source.matchAll(/case '(charge\.dispute\.[a-z_]+)'/g)].map((m) => m[1])
    // Guards the extraction itself: an empty list would pass everything below.
    expect(handled).toEqual(
      expect.arrayContaining(['charge.dispute.created', 'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated', 'charge.dispute.closed'])
    )

    const checklist = fs.readFileSync(path.join(ROOT, 'docs', 'PRE-LAUNCH-CHECKLIST.md'), 'utf8')
    for (const event of new Set(handled)) expect(checklist).toContain(event)
  })

  it('says that funds_reinstated and closed are what return a seller their money', () => {
    const checklist = fs.readFileSync(path.join(ROOT, 'docs', 'PRE-LAUNCH-CHECKLIST.md'), 'utf8')
    // Subscribing funds_withdrawn alone fails in the worst direction: sellers
    // are debited and a dispute MyVow wins never gives it back. The checklist
    // has to say so, not just list the names.
    const span = checklist.slice(checklist.indexOf('charge.dispute.funds_reinstated'))
    expect(span).toMatch(/give a seller their money back/i)
  })
})
