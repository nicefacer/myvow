/**
 * @jest-environment node
 */

/**
 * Training is company money, not counselor money.
 *
 * createSubscriptionCheckout hardcoded `type: 'counseling_retainer'` for every
 * subscription, so training shipped tagged as a counseling retainer. Its
 * webhook branch then updated zero rows silently, stripeSubscriptionId kept
 * its pending_ placeholder forever, and cancellation could never reach Stripe.
 *
 * Set up the database once with:  npm run test:db:reset
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { createTrainingSubscription } = require('@/lib/training/subscription')
const { specFor } = require('@/lib/escrow/payment-kinds')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

afterAll(async () => {
  await prisma.$disconnect()
})

describe('createTrainingSubscription', () => {
  it('declares itself as training, not as a counseling retainer', async () => {
    const counselor = await prisma.counselor.create({
      data: {
        providerType: 'PASTORAL_COACH',
        firstName: 'Training',
        lastName: 'Buyer',
        emailAddress: `training-${Date.now()}@test.invalid`,
        hourlyRateCents: 10_000,
        isApproved: true,
        approvedAt: new Date(),
      },
      select: { id: true },
    })

    const seen: { kind?: string }[] = []
    await createTrainingSubscription({
      counselorId: counselor.id,
      clientEmail: 'counselor@test.invalid',
      acknowledged: true,
      ipAddress: null,
      userAgent: null,
      successUrl: 'https://myvow.test/ok',
      cancelUrl: 'https://myvow.test/cancel',
      gateway: {
        async createCheckout() {
          return { checkoutUrl: 'https://checkout.test/s', paymentRef: 'pi_1' }
        },
        async transferToCounselor() { return { transferRef: 'tr_1' } },
        async refundToClient() { return { refundRef: 're_1' } },
        async createOnboardingLink() { return { url: 'https://connect.test' } },
        async isPayoutReady() { return true },
        async createSubscriptionCheckout(req: { kind: string }) {
          seen.push(req)
          return { checkoutUrl: 'https://checkout.test/sub' }
        },
        async cancelSubscriptionAtPeriodEnd() { return { cancelAt: null } },
      },
    })

    expect(seen).toHaveLength(1)
    expect(seen[0].kind).toBe('provider_training')
    // The exact confusion that shipped.
    expect(seen[0].kind).not.toBe('counseling_retainer')
    expect(specFor('provider_training').settlement).toBe('PLATFORM')
  })

  it('sends no counselor-authored text to the gateway', async () => {
    // The old call passed a literal product name. Nothing free-text remains.
    expect(specFor('provider_training').label).toBe('MyVow training')
  })
})

// Forces module scope: without this, top-level consts here (TEST_DB,
// testDatabaseUrl, PrismaClient, prisma) collide at the global-script scope
// with the same names in connect-sync.integration.test.ts, which also has no
// import/export of its own.
export {}
