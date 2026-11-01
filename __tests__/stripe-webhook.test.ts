/**
 * The webhook's dispatch decision, isolated from Stripe signature
 * verification and from the database.
 *
 * What matters here is that a payment always lands in exactly one branch, and
 * that a payment landing in none is loud. A charge that matches no branch is
 * money taken with nothing recorded.
 */
import { kindFromMetadataType } from '@/lib/escrow/payment-kinds'
import { dispatchCheckoutCompleted } from '@/lib/stripe-checkout'
import type Stripe from 'stripe'

describe('webhook dispatch', () => {
  it('resolves each metadata type to exactly one kind', () => {
    expect(kindFromMetadataType('counseling_escrow')).toBe('counseling_session')
    expect(kindFromMetadataType('counseling_package')).toBe('counseling_package')
    expect(kindFromMetadataType('counseling_retainer')).toBe('counseling_retainer')
    expect(kindFromMetadataType('provider_training')).toBe('provider_training')
    expect(kindFromMetadataType('course_enrollment')).toBe('course_enrollment')
    expect(kindFromMetadataType('shop')).toBe('shop_order')
  })

  it('does not silently accept a mistyped metadata type', () => {
    // The failure this guards: a typo produces a successful charge, no escrow,
    // no error and no log line.
    expect(kindFromMetadataType('counseling_esrow')).toBeNull()
    expect(kindFromMetadataType('counselling_escrow')).toBeNull()
  })

  it('does not route training down the retainer branch', () => {
    // The live defect this replaces.
    expect(kindFromMetadataType('provider_training')).not.toBe('counseling_retainer')
  })

  it('treats absent metadata as unrecognised rather than as a default kind', () => {
    expect(kindFromMetadataType(undefined)).toBeNull()
    expect(kindFromMetadataType(null)).toBeNull()
    expect(kindFromMetadataType('')).toBeNull()
  })

  it('resolves the church subscription metadata type', () => {
    expect(kindFromMetadataType('church_subscription')).toBe('church_subscription')
  })

  it('resolves the AI subscription metadata type', () => {
    expect(kindFromMetadataType('ai_subscription')).toBe('ai_subscription')
  })
})

describe('dispatchCheckoutCompleted', () => {
  it('logs an error and does not throw when the metadata type is unrecognised', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expect(
        dispatchCheckoutCompleted({
          id: 'cs_test_unknown',
          metadata: { type: 'counseling_esrow' },
        } as unknown as Stripe.Checkout.Session)
      ).resolves.toBeUndefined()
      expect(spy).toHaveBeenCalledTimes(1)
      expect(spy.mock.calls[0][1]).toMatchObject({
        sessionId: 'cs_test_unknown',
        metadataType: 'counseling_esrow',
      })
    } finally {
      spy.mockRestore()
    }
  })

  it('logs an error when metadata is absent entirely', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await dispatchCheckoutCompleted({ id: 'cs_test_nometa' } as unknown as Stripe.Checkout.Session)
      expect(spy).toHaveBeenCalledTimes(1)
      expect(spy.mock.calls[0][1]).toMatchObject({ sessionId: 'cs_test_nometa', metadataType: null })
    } finally {
      spy.mockRestore()
    }
  })
})
