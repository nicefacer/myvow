/**
 * Church billing through Stripe: the pure plan rules, the webhook-only writes,
 * and the checkout dispatch that grants a plan. No database: the Prisma
 * client is mocked, so these assert exactly what each event writes.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
const mockUpdateMany = jest.fn().mockResolvedValue({ count: 1 })
jest.mock('@/lib/prisma', () => ({
  prisma: { church: { updateMany: (...args: unknown[]) => mockUpdateMany(...args) } },
}))

import type Stripe from 'stripe'
import {
  SEATS_FOR_TIER,
  UNSUBSCRIBED_SEATS,
  activateChurchSubscription,
  endChurchSubscription,
  hasLiveChurchSubscription,
  isSellableChurchTier,
  markChurchSubscriptionPastDue,
  priceIdForChurchTier,
  restoreChurchSubscription,
  syncChurchSubscriptionPlan,
} from '@/lib/church/subscription'
import { CHURCH_TIERS } from '@/lib/pricing'
import { dispatchCheckoutCompleted } from '@/lib/stripe-checkout'

beforeEach(() => mockUpdateMany.mockClear())

describe('church plans sold online', () => {
  it('sells Community and Impact, and keeps Enterprise for a conversation', () => {
    expect(isSellableChurchTier('COMMUNITY')).toBe(true)
    expect(isSellableChurchTier('IMPACT')).toBe(true)
    expect(isSellableChurchTier('ENTERPRISE')).toBe(false)
    expect(isSellableChurchTier('community')).toBe(false)
    expect(isSellableChurchTier(undefined)).toBe(false)
  })

  it('grants the seats each plan publishes on the pricing page', () => {
    for (const id of ['COMMUNITY', 'IMPACT'] as const) {
      const published = CHURCH_TIERS.find((t) => t.id === id)!.size
      expect(published).toContain(SEATS_FOR_TIER[id].toLocaleString('en-US'))
    }
  })

  it('treats only an ACTIVE or PAST_DUE subscription with an id as live', () => {
    expect(hasLiveChurchSubscription({ billingStatus: 'ACTIVE', stripeSubscriptionId: 'sub_1' })).toBe(true)
    expect(hasLiveChurchSubscription({ billingStatus: 'PAST_DUE', stripeSubscriptionId: 'sub_1' })).toBe(true)
    expect(hasLiveChurchSubscription({ billingStatus: 'CANCELED', stripeSubscriptionId: null })).toBe(false)
    expect(hasLiveChurchSubscription({ billingStatus: 'NONE', stripeSubscriptionId: null })).toBe(false)
    expect(hasLiveChurchSubscription({ billingStatus: 'ACTIVE', stripeSubscriptionId: null })).toBe(false)
  })
})

describe('priceIdForChurchTier', () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env = { ...saved }
  })

  it('reads each plan price id from its own environment variable', () => {
    process.env.STRIPE_PRICE_CHURCH_COMMUNITY = 'price_comm'
    process.env.STRIPE_PRICE_CHURCH_IMPACT = 'price_imp'
    expect(priceIdForChurchTier('COMMUNITY')).toBe('price_comm')
    expect(priceIdForChurchTier('IMPACT')).toBe('price_imp')
  })

  it('fails loudly when the price id is not configured', () => {
    delete process.env.STRIPE_PRICE_CHURCH_IMPACT
    expect(() => priceIdForChurchTier('IMPACT')).toThrow(/STRIPE_PRICE_CHURCH_IMPACT/)
  })
})

describe('webhook writes', () => {
  it('activation sets the plan, its seats, ACTIVE and the Stripe ids', async () => {
    await activateChurchSubscription({
      churchId: 'church-1',
      tier: 'IMPACT',
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
    })
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: 'church-1' },
      data: {
        subscriptionTier: 'IMPACT',
        maxMemberLicenses: 2000,
        billingStatus: 'ACTIVE',
        stripeCustomerId: 'cus_1',
        stripeSubscriptionId: 'sub_1',
      },
    })
  })

  it('a failed renewal flags PAST_DUE and keeps the plan and seats', async () => {
    await markChurchSubscriptionPastDue('sub_1')
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { stripeSubscriptionId: 'sub_1' },
      data: { billingStatus: 'PAST_DUE' },
    })
  })

  it('a later successful renewal lifts only PAST_DUE back to ACTIVE', async () => {
    await restoreChurchSubscription('sub_1')
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { stripeSubscriptionId: 'sub_1', billingStatus: 'PAST_DUE' },
      data: { billingStatus: 'ACTIVE' },
    })
  })

  it('an ended subscription is CANCELED, its id cleared, seats back to the basic allowance', async () => {
    await endChurchSubscription('sub_1')
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { stripeSubscriptionId: 'sub_1' },
      data: { billingStatus: 'CANCELED', stripeSubscriptionId: null, maxMemberLicenses: UNSUBSCRIBED_SEATS },
    })
  })
})

describe('plan switch in the billing portal', () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env = { ...saved }
  })

  it('moves the church to the plan and seats its new Price sells', async () => {
    process.env.STRIPE_PRICE_CHURCH_COMMUNITY = 'price_comm'
    process.env.STRIPE_PRICE_CHURCH_IMPACT = 'price_imp'
    await syncChurchSubscriptionPlan('sub_1', 'price_imp')
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { stripeSubscriptionId: 'sub_1' },
      data: { subscriptionTier: 'IMPACT', maxMemberLicenses: 2000 },
    })
  })

  it('writes nothing for a Price that is not a church plan', async () => {
    process.env.STRIPE_PRICE_CHURCH_COMMUNITY = 'price_comm'
    process.env.STRIPE_PRICE_CHURCH_IMPACT = 'price_imp'
    await syncChurchSubscriptionPlan('sub_1', 'price_stander')
    await syncChurchSubscriptionPlan('sub_1', undefined)
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })
})

describe('checkout.session.completed for a church', () => {
  it('activates the church plan named in the metadata', async () => {
    await dispatchCheckoutCompleted({
      id: 'cs_church',
      metadata: { type: 'church_subscription', churchId: 'church-9', tier: 'COMMUNITY' },
      customer: 'cus_9',
      subscription: 'sub_9',
    } as unknown as Stripe.Checkout.Session)
    expect(mockUpdateMany).toHaveBeenCalledTimes(1)
    expect(mockUpdateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'church-9' },
      data: { subscriptionTier: 'COMMUNITY', maxMemberLicenses: 500, billingStatus: 'ACTIVE' },
    })
  })

  it('grants nothing when the tier is not a sellable plan', async () => {
    await dispatchCheckoutCompleted({
      id: 'cs_church_bad',
      metadata: { type: 'church_subscription', churchId: 'church-9', tier: 'ENTERPRISE' },
    } as unknown as Stripe.Checkout.Session)
    expect(mockUpdateMany).not.toHaveBeenCalled()
  })
})
