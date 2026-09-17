/**
 * @jest-environment node
 */

/**
 * How the Stripe adapter reads the fee Stripe actually charged.
 *
 * The counselor's payout is the charge less the 17% take less this fee, so
 * the reading has to be exact: the fee is on the charge's balance
 * transaction, which Stripe only returns in full when it is expanded. The
 * objects below are shaped as Stripe returns them for the exact `expand`
 * paths the adapter asks for, and the tests assert those paths were asked
 * for -- a mock that answered any call with a fee would prove nothing.
 */

const mockStripe = {
  checkout: { sessions: { retrieve: jest.fn() } },
  invoices: { retrieve: jest.fn() },
  refunds: { create: jest.fn() },
}
jest.mock('@/lib/stripe', () => ({
  get stripe() {
    return mockStripe
  },
}))

import { feeFromCharge, stripeGateway } from '@/lib/escrow/stripe-gateway'
import type Stripe from 'stripe'

beforeEach(() => {
  jest.resetAllMocks()
})

function balanceTransaction(overrides: Record<string, unknown> = {}) {
  return {
    id: 'txn_1Abc',
    object: 'balance_transaction',
    type: 'charge',
    status: 'pending',
    amount: 10_000,
    currency: 'usd',
    fee: 320,
    net: 9_680,
    fee_details: [
      {
        amount: 320,
        application: null,
        currency: 'usd',
        description: 'Stripe processing fees',
        type: 'stripe_fee',
      },
    ],
    ...overrides,
  }
}

function charge(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ch_1Abc',
    object: 'charge',
    status: 'succeeded',
    paid: true,
    captured: true,
    amount: 10_000,
    amount_captured: 10_000,
    amount_refunded: 0,
    currency: 'usd',
    balance_transaction: balanceTransaction(),
    ...overrides,
  }
}

/** A Checkout Session retrieved with expand payment_intent.latest_charge.balance_transaction. */
function paidSession(chargeOverrides: Record<string, unknown> = {}) {
  return {
    id: 'cs_test_1',
    object: 'checkout.session',
    mode: 'payment',
    status: 'complete',
    payment_status: 'paid',
    amount_total: 10_000,
    currency: 'usd',
    payment_intent: {
      id: 'pi_1Abc',
      object: 'payment_intent',
      status: 'succeeded',
      amount: 10_000,
      currency: 'usd',
      latest_charge: charge(chargeOverrides),
    },
  }
}

describe('stripeGateway.settledProcessorFee', () => {
  it('reads balance_transaction.fee from a paid checkout session: $3.20 on $100.00', async () => {
    mockStripe.checkout.sessions.retrieve.mockResolvedValue(paidSession())

    const fee = await stripeGateway.settledProcessorFee('cs_test_1')

    expect(mockStripe.checkout.sessions.retrieve).toHaveBeenCalledWith('cs_test_1', {
      expand: ['payment_intent.latest_charge.balance_transaction'],
    })
    expect(fee).toEqual({
      status: 'settled',
      feeCents: 320,
      feeCurrency: 'usd',
      chargeAmountCents: 10_000,
      chargeCurrency: 'usd',
      feeRef: 'txn_1Abc',
    })
  })

  it('includes tax Stripe levies on its own fee', async () => {
    mockStripe.checkout.sessions.retrieve.mockResolvedValue(
      paidSession({
        balance_transaction: balanceTransaction({
          fee: 384,
          fee_details: [
            { amount: 320, application: null, currency: 'usd', description: 'Stripe processing fees', type: 'stripe_fee' },
            { amount: 64, application: null, currency: 'usd', description: 'VAT', type: 'tax' },
          ],
        }),
      })
    )
    const fee = await stripeGateway.settledProcessorFee('cs_test_1')
    expect(fee).toMatchObject({ status: 'settled', feeCents: 384 })
  })

  it('reports pending, not zero, for a session that is not paid yet', async () => {
    mockStripe.checkout.sessions.retrieve.mockResolvedValue({
      ...paidSession(),
      payment_status: 'unpaid',
    })
    const fee = await stripeGateway.settledProcessorFee('cs_test_1')
    expect(fee.status).toBe('pending')
  })

  it('reports pending while the charge has no balance transaction', async () => {
    mockStripe.checkout.sessions.retrieve.mockResolvedValue(
      paidSession({ balance_transaction: null })
    )
    expect((await stripeGateway.settledProcessorFee('cs_test_1')).status).toBe('pending')
  })

  it('reads a retainer invoice through its charge', async () => {
    mockStripe.invoices.retrieve.mockResolvedValue({
      id: 'in_1Abc',
      object: 'invoice',
      status: 'paid',
      amount_paid: 10_000,
      charge: charge(),
    })
    const fee = await stripeGateway.settledProcessorFee('in_1Abc')
    expect(mockStripe.invoices.retrieve).toHaveBeenCalledWith('in_1Abc', {
      expand: ['charge.balance_transaction'],
    })
    expect(fee).toMatchObject({ status: 'settled', feeCents: 320, feeRef: 'txn_1Abc' })
  })

  it('refuses an invoice paid without a charge rather than assuming a zero fee', async () => {
    mockStripe.invoices.retrieve.mockResolvedValue({
      id: 'in_credit',
      object: 'invoice',
      status: 'paid',
      amount_paid: 10_000,
      charge: null,
    })
    expect((await stripeGateway.settledProcessorFee('in_credit')).status).toBe('unsupported')
  })

  it('refuses a reference it does not recognise', async () => {
    expect((await stripeGateway.settledProcessorFee('pending_abc')).status).toBe('unsupported')
    expect(mockStripe.checkout.sessions.retrieve).not.toHaveBeenCalled()
  })
})

describe('feeFromCharge', () => {
  const asCharge = (o: unknown) => o as Stripe.Charge

  it('refuses a platform application fee inside the fee', () => {
    const result = feeFromCharge(
      asCharge(
        charge({
          balance_transaction: balanceTransaction({
            fee: 500,
            fee_details: [
              { amount: 320, application: null, currency: 'usd', description: 'Stripe', type: 'stripe_fee' },
              { amount: 180, application: 'ca_1', currency: 'usd', description: 'App', type: 'application_fee' },
            ],
          }),
        })
      )
    )
    expect(result.status).toBe('unsupported')
  })

  it('refuses a fee that does not equal its itemised parts', () => {
    const result = feeFromCharge(
      asCharge(charge({ balance_transaction: balanceTransaction({ fee: 321 }) }))
    )
    expect(result.status).toBe('unsupported')
  })

  it('refuses an unexpanded balance transaction', () => {
    const result = feeFromCharge(asCharge(charge({ balance_transaction: 'txn_1Abc' })))
    expect(result.status).toBe('unsupported')
  })

  it('treats a failed or unpaid charge as not settled', () => {
    expect(feeFromCharge(asCharge(charge({ status: 'failed', paid: false }))).status).toBe('pending')
    expect(feeFromCharge('ch_1Abc').status).toBe('pending')
    expect(feeFromCharge(null).status).toBe('pending')
  })

  it('reports what was captured, and the settlement currency separately', () => {
    const result = feeFromCharge(
      asCharge(
        charge({
          currency: 'eur',
          amount_captured: 9_000,
          balance_transaction: balanceTransaction({ currency: 'usd' }),
        })
      )
    )
    expect(result).toMatchObject({
      status: 'settled',
      chargeAmountCents: 9_000,
      chargeCurrency: 'eur',
      feeCurrency: 'usd',
    })
  })
})

describe('stripeGateway.refundToClient', () => {
  it('refunds a retainer period against its invoice charge, not as a session', async () => {
    mockStripe.invoices.retrieve.mockResolvedValue({ id: 'in_1Abc', charge: 'ch_1Abc' })
    mockStripe.refunds.create.mockResolvedValue({ id: 're_1' })

    const result = await stripeGateway.refundToClient({
      paymentRef: 'in_1Abc',
      amountCents: 5_000,
      escrowId: 'e-1',
    })

    expect(result).toEqual({ refundRef: 're_1' })
    expect(mockStripe.checkout.sessions.retrieve).not.toHaveBeenCalled()
    expect(mockStripe.refunds.create).toHaveBeenCalledWith(
      { charge: 'ch_1Abc', amount: 5_000 },
      { idempotencyKey: 'escrow-refund-e-1-5000' }
    )
  })

  it('still refunds a checkout session through its payment intent', async () => {
    mockStripe.checkout.sessions.retrieve.mockResolvedValue({ id: 'cs_1', payment_intent: 'pi_1' })
    mockStripe.refunds.create.mockResolvedValue({ id: 're_2' })

    await stripeGateway.refundToClient({ paymentRef: 'cs_1', amountCents: 100, escrowId: 'e-2' })

    expect(mockStripe.refunds.create).toHaveBeenCalledWith(
      { payment_intent: 'pi_1', amount: 100 },
      { idempotencyKey: 'escrow-refund-e-2-100' }
    )
  })
})
