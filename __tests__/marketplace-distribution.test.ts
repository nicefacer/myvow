/**
 * @jest-environment node
 */
import Stripe from 'stripe'

// Getters, because imports are hoisted above these consts and the factories
// run before they are initialised.
//
// Stripe and Prisma are replaced so these tests exercise this module's money
// decisions with no credentials and no database. activePlatformFeeBps is the
// REAL ledger function, reading from the mocked Prisma below, so the
// per-counselor test proves the same resolution order the ledger uses.
const mockStripe = {
  accounts: { create: jest.fn() },
  accountLinks: { create: jest.fn() },
  paymentIntents: { create: jest.fn() },
  transfers: { create: jest.fn() },
  refunds: { create: jest.fn() },
}
jest.mock('@/lib/stripe', () => ({
  get stripe() {
    return mockStripe
  },
}))

const mockPrisma = {
  counselor: { findUnique: jest.fn() },
  platformFeeSetting: { findFirst: jest.fn() },
}
jest.mock('@/lib/prisma', () => ({
  get prisma() {
    return mockPrisma
  },
}))

import {
  calculateMarketplaceFeeBreakdown,
  calculateMarketplaceFeeBreakdownForCounselor,
  calculateCooldownExpiration,
  chargeClientToPlatformEscrow,
  createCoachConnectedAccount,
  merchantCategoryFor,
  releaseEscrowToCoach,
  COOLDOWN_WINDOW_HOURS,
  CLINICAL_THERAPIST_MCC,
} from '@/lib/escrow/marketplace-distribution'
import { CLIENT_WINDOW_HOURS } from '@/lib/escrow/ledger'
import { DEFAULT_PLATFORM_FEE_BPS } from '@/lib/escrow/money'
import { PLATFORM_TAKE_RATE } from '@/lib/coach-marketplace'

beforeEach(() => {
  jest.resetAllMocks()
})

describe('Marketplace Distribution Logic', () => {
  describe('calculateMarketplaceFeeBreakdown (flat 17%, merchant fees included)', () => {
    it('matches the rate counselors formally accept', () => {
      // TAKE_RATE_TERMS is built from PLATFORM_TAKE_RATE; the escrow default
      // must be the same figure, in basis points.
      expect(DEFAULT_PLATFORM_FEE_BPS).toBe(PLATFORM_TAKE_RATE * 100)
    })

    it('splits a $100.00 session into $17.00 platform and $83.00 counselor', () => {
      const breakdown = calculateMarketplaceFeeBreakdown(10000)

      expect(breakdown).toEqual({
        grossAmountCents: 10000,
        platformFeeBps: 1700,
        platformTakeCents: 1700,
        // Nothing beyond the platform share: the card fee is inside it.
        totalPlatformDeductionCents: 1700,
        coachPayoutCents: 8300,
      })
      expect(breakdown.coachPayoutCents + breakdown.totalPlatformDeductionCents).toBe(
        breakdown.grossAmountCents
      )
    })

    it('splits a $50.00 session into $8.50 and $41.50', () => {
      const breakdown = calculateMarketplaceFeeBreakdown(5000)

      expect(breakdown.grossAmountCents).toBe(5000)
      expect(breakdown.platformTakeCents).toBe(850)
      expect(breakdown.totalPlatformDeductionCents).toBe(850)
      expect(breakdown.coachPayoutCents).toBe(4150)
    })

    it.each([
      // gross, platform (floored), counselor (remainder)
      [1, 0, 1],
      [99, 16, 83],
      [101, 17, 84],
      [333, 56, 277],
      [9999, 1699, 8300],
      [10001, 1700, 8301],
      [12345, 2098, 10247],
      [1234567, 209876, 1024691],
    ])('splits %i cents exactly: no cent created or lost', (gross, platform, counselor) => {
      const breakdown = calculateMarketplaceFeeBreakdown(gross)
      expect(breakdown.platformTakeCents).toBe(platform)
      expect(breakdown.coachPayoutCents).toBe(counselor)
      expect(breakdown.platformTakeCents + breakdown.coachPayoutCents).toBe(gross)
    })

    it('conserves every amount from 0 to 5000 cents at several rates', () => {
      // Collected rather than asserted per amount: 35,000 expect() calls take
      // seconds, and one list of offenders is the more useful failure anyway.
      const broken: string[] = []
      for (const bps of [0, 1, 1500, 1700, 2000, 9999, 10000]) {
        for (let gross = 0; gross <= 5000; gross += 1) {
          const b = calculateMarketplaceFeeBreakdown(gross, bps)
          if (
            b.platformTakeCents + b.coachPayoutCents !== gross ||
            !Number.isInteger(b.platformTakeCents) ||
            b.platformTakeCents < 0 ||
            b.coachPayoutCents < 0
          ) {
            broken.push(`${gross}@${bps}`)
          }
        }
      }
      expect(broken).toEqual([])
    })

    it('handles zero amount safely', () => {
      const breakdown = calculateMarketplaceFeeBreakdown(0)
      expect(breakdown.coachPayoutCents).toBe(0)
      expect(breakdown.platformTakeCents).toBe(0)
    })

    it('rejects negative or fractional amounts', () => {
      expect(() => calculateMarketplaceFeeBreakdown(-100)).toThrow()
      expect(() => calculateMarketplaceFeeBreakdown(100.5)).toThrow()
    })

    it('rejects a float rate instead of reading 0.2 as a rate', () => {
      expect(() => calculateMarketplaceFeeBreakdown(10000, 0.2)).toThrow()
      expect(() => calculateMarketplaceFeeBreakdown(10000, 10001)).toThrow()
      expect(() => calculateMarketplaceFeeBreakdown(10000, -1)).toThrow()
    })
  })

  describe('per-counselor rate', () => {
    it("uses the counselor's negotiated override", async () => {
      mockPrisma.counselor.findUnique.mockResolvedValue({ platformFeeBpsOverride: 1200 })

      const breakdown = await calculateMarketplaceFeeBreakdownForCounselor('c-1', 10000)

      expect(breakdown.platformFeeBps).toBe(1200)
      expect(breakdown.platformTakeCents).toBe(1200)
      expect(breakdown.coachPayoutCents).toBe(8800)
      expect(mockPrisma.platformFeeSetting.findFirst).not.toHaveBeenCalled()
    })

    it('falls back to the active platform setting', async () => {
      mockPrisma.counselor.findUnique.mockResolvedValue({ platformFeeBpsOverride: null })
      mockPrisma.platformFeeSetting.findFirst.mockResolvedValue({ feeBps: 1500 })

      const breakdown = await calculateMarketplaceFeeBreakdownForCounselor('c-1', 10000)
      expect(breakdown.platformFeeBps).toBe(1500)
      expect(breakdown.coachPayoutCents).toBe(8500)
    })

    it('falls back to the compiled-in 17% when nothing is configured', async () => {
      mockPrisma.counselor.findUnique.mockResolvedValue({ platformFeeBpsOverride: null })
      mockPrisma.platformFeeSetting.findFirst.mockResolvedValue(null)

      const breakdown = await calculateMarketplaceFeeBreakdownForCounselor('c-1', 10000)
      expect(breakdown.platformFeeBps).toBe(1700)
      expect(breakdown.coachPayoutCents).toBe(8300)
    })
  })

  describe('releaseEscrowToCoach', () => {
    // Booked at a negotiated 12% when the platform default was, and still is,
    // 17%. A release that recomputed from constants would pay 8300, not 8800.
    const bookedAt12Percent = {
      grossAmountCents: 10000,
      platformFeeBps: 1200,
      platformTakeCents: 1200,
      coachPayoutCents: 8800,
    }

    it('pays the split recorded at booking, not one recomputed from constants', async () => {
      mockStripe.transfers.create.mockResolvedValue({ id: 'tr_1' })

      const result = await releaseEscrowToCoach({
        coachStripeAccountId: 'acct_1',
        sessionId: 's-1',
        currency: 'USD',
        recordedSplit: bookedAt12Percent,
      })

      expect(result).toEqual({ transferId: 'tr_1', amountTransferredCents: 8800 })
      const [body, options] = mockStripe.transfers.create.mock.calls[0]
      expect(body.amount).toBe(8800)
      expect(body.currency).toBe('usd')
      expect(body.destination).toBe('acct_1')
      expect(body.metadata.platformFeeBps).toBe('1200')
      expect(options).toEqual({ idempotencyKey: 'marketplace-release-s-1' })
    })

    it('honours the recorded currency', async () => {
      mockStripe.transfers.create.mockResolvedValue({ id: 'tr_2' })
      await releaseEscrowToCoach({
        coachStripeAccountId: 'acct_1',
        sessionId: 's-2',
        currency: 'NGN',
        recordedSplit: bookedAt12Percent,
      })
      expect(mockStripe.transfers.create.mock.calls[0][0].currency).toBe('ngn')
    })

    it('refuses a recorded split that does not sum to its gross', async () => {
      await expect(
        releaseEscrowToCoach({
          coachStripeAccountId: 'acct_1',
          sessionId: 's-3',
          currency: 'usd',
          recordedSplit: { ...bookedAt12Percent, coachPayoutCents: 8801 },
        })
      ).rejects.toThrow('must equal grossAmountCents')
      expect(mockStripe.transfers.create).not.toHaveBeenCalled()
    })

    it('refuses a fractional recorded amount and a malformed currency', async () => {
      await expect(
        releaseEscrowToCoach({
          coachStripeAccountId: 'acct_1',
          sessionId: 's-4',
          currency: 'usd',
          recordedSplit: { ...bookedAt12Percent, platformTakeCents: 1199.5, coachPayoutCents: 8800.5 },
        })
      ).rejects.toThrow('non-negative integer')
      await expect(
        releaseEscrowToCoach({
          coachStripeAccountId: 'acct_1',
          sessionId: 's-4',
          currency: 'dollars',
          recordedSplit: bookedAt12Percent,
        })
      ).rejects.toThrow('ISO 4217')
      expect(mockStripe.transfers.create).not.toHaveBeenCalled()
    })
  })

  describe('chargeClientToPlatformEscrow', () => {
    const params = {
      customerId: 'cus_1',
      paymentMethodId: 'pm_1',
      totalAmountCents: 10000,
      currency: 'KES',
      sessionId: 's-9',
    }

    it('surfaces a 3-D Secure challenge instead of failing the charge', async () => {
      mockStripe.paymentIntents.create.mockResolvedValue({
        id: 'pi_3ds',
        status: 'requires_action',
        client_secret: 'pi_3ds_secret_abc',
        next_action: { type: 'use_stripe_sdk' },
      })

      const result = await chargeClientToPlatformEscrow(params)

      expect(result).toEqual({
        outcome: 'requires_action',
        paymentIntentId: 'pi_3ds',
        transferGroup: 'session_s-9',
        clientSecret: 'pi_3ds_secret_abc',
        nextActionType: 'use_stripe_sdk',
      })
      const [body, options] = mockStripe.paymentIntents.create.mock.calls[0]
      expect(body.use_stripe_sdk).toBe(true)
      expect(body.confirm).toBe(true)
      expect(options).toEqual({ idempotencyKey: 'marketplace-charge-s-9' })
    })

    it('honours the currency it is given', async () => {
      mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_ok', status: 'succeeded' })

      const result = await chargeClientToPlatformEscrow(params)

      expect(result).toEqual({
        outcome: 'succeeded',
        paymentIntentId: 'pi_ok',
        transferGroup: 'session_s-9',
      })
      expect(mockStripe.paymentIntents.create.mock.calls[0][0].currency).toBe('kes')
    })

    it('treats an unpaid status as a failure, never as paid', async () => {
      mockStripe.paymentIntents.create.mockResolvedValue({
        id: 'pi_bad',
        status: 'requires_payment_method',
      })
      await expect(chargeClientToPlatformEscrow(params)).rejects.toThrow('requires_payment_method')
    })

    it('reports a card decline', async () => {
      mockStripe.paymentIntents.create.mockRejectedValue(
        new Stripe.errors.StripeCardError({ message: 'Your card was declined.', type: 'card_error' })
      )
      await expect(chargeClientToPlatformEscrow(params)).rejects.toThrow('Card declined')
    })

    it('rejects a fractional amount before calling Stripe', async () => {
      await expect(
        chargeClientToPlatformEscrow({ ...params, totalAmountCents: 99.99 })
      ).rejects.toThrow('positive integer')
      expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
    })
  })

  describe('merchant category by provider type', () => {
    it('declares a clinical therapist as health services (8099)', () => {
      expect(merchantCategoryFor('CLINICAL_THERAPIST')).toBe('8099')
      expect(CLINICAL_THERAPIST_MCC).toBe('8099')
      expect(() => merchantCategoryFor('CLINICAL_THERAPIST', '7299')).toThrow()
    })

    it('never declares a pastoral coach as health services', () => {
      expect(merchantCategoryFor('PASTORAL_COACH')).toBeUndefined()
      expect(merchantCategoryFor('PASTORAL_COACH', '7299')).toBe('7299')
      expect(() => merchantCategoryFor('PASTORAL_COACH', '8099')).toThrow('not a health practitioner')
      expect(() => merchantCategoryFor('PASTORAL_COACH', '72')).toThrow('four digits')
    })

    it('refuses to onboard the AI companion', () => {
      expect(() => merchantCategoryFor('AI_COMPANION')).toThrow('not a payee')
    })

    it('sends no MCC to Stripe for a pastoral coach unless one is given', async () => {
      mockStripe.accounts.create.mockResolvedValue({ id: 'acct_p' })
      mockStripe.accountLinks.create.mockResolvedValue({ url: 'https://connect.test/p' })

      await createCoachConnectedAccount({
        email: 'coach@example.test',
        providerType: 'PASTORAL_COACH',
        refreshUrl: 'https://app.test/r',
        returnUrl: 'https://app.test/x',
      })

      const profile = mockStripe.accounts.create.mock.calls[0][0].business_profile
      expect(profile).not.toHaveProperty('mcc')
      expect(profile.product_description).toMatch(/non-clinical/)
    })

    it('sends 8099 to Stripe for a clinical therapist', async () => {
      mockStripe.accounts.create.mockResolvedValue({ id: 'acct_c' })
      mockStripe.accountLinks.create.mockResolvedValue({ url: 'https://connect.test/c' })

      const result = await createCoachConnectedAccount({
        email: 'lmft@example.test',
        providerType: 'CLINICAL_THERAPIST',
        refreshUrl: 'https://app.test/r',
        returnUrl: 'https://app.test/x',
      })

      expect(result).toEqual({ accountId: 'acct_c', onboardingUrl: 'https://connect.test/c' })
      expect(mockStripe.accounts.create.mock.calls[0][0].business_profile.mcc).toBe('8099')
    })

    it('creates nothing when the provider type cannot be onboarded', async () => {
      await expect(
        createCoachConnectedAccount({
          email: 'ai@example.test',
          providerType: 'AI_COMPANION',
          refreshUrl: 'https://app.test/r',
          returnUrl: 'https://app.test/x',
        })
      ).rejects.toThrow('not a payee')
      expect(mockStripe.accounts.create).not.toHaveBeenCalled()
    })
  })

  describe('client window', () => {
    it("is the ledger's window, not a second one", () => {
      expect(COOLDOWN_WINDOW_HOURS).toBe(CLIENT_WINDOW_HOURS)
      expect(COOLDOWN_WINDOW_HOURS).toBe(72)

      const baseDate = new Date('2026-09-01T12:00:00Z')
      const expiresAt = calculateCooldownExpiration(baseDate)

      expect(expiresAt.toISOString()).toBe('2026-09-04T12:00:00.000Z')
      expect(expiresAt.getTime() - baseDate.getTime()).toBe(72 * 3600 * 1000)
    })
  })
})
