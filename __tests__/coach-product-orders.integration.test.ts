/**
 * @jest-environment node
 */

/**
 * The coach-product money path against a real database, Stripe faked:
 * checkout freezes the take and snapshots the package, the webhook is
 * idempotent and amount-checked, delivery moves only along the table, payouts
 * refuse while the processor fee is unknown and never count tax as the coach's
 * money, and refunds reverse a transfer that already happened.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()
process.env.NEXT_PUBLIC_APP_URL = 'https://myvow.test'

const notify = jest.fn()
jest.mock('@/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const orders = require('@/lib/coach-products/orders') as typeof import('@/lib/coach-products/orders')
const products = require('@/lib/coach-products/products') as typeof import('@/lib/coach-products/products')
const { activePlatformFeeBps } = require('@/lib/escrow/ledger') as typeof import('@/lib/escrow/ledger')
/* eslint-enable @typescript-eslint/no-require-imports */
const {
  resolvePurchasable,
  startProductCheckout,
  markOrderPaid,
  markOrderExpired,
  coachMove,
  buyerMove,
  runProductOrderSweep,
  refundOrder,
  productPayoutCents,
} = orders
type FakeStripe = import('@/lib/coach-products/orders').ProductSalesStripe & {
  [K in keyof import('@/lib/coach-products/orders').ProductSalesStripe]: jest.Mock
}

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
const DAY = 86_400_000
const PRICE = 30_000
const TITLE = 'Healing after an affair intensive'

function fakeStripe(over: Partial<Record<string, jest.Mock>> = {}): FakeStripe {
  return {
    createCheckoutSession: jest.fn(async () => ({ id: `cs_${run}_${++n}`, url: 'https://checkout.stripe.test/c' })),
    settledProcessorFee: jest.fn(async () => ({
      status: 'settled',
      feeCents: 900,
      feeCurrency: 'usd',
      chargeAmountCents: PRICE,
      chargeCurrency: 'usd',
      feeRef: 'txn_1',
    })),
    createRefund: jest.fn(async () => ({ id: `re_${run}_${++n}` })),
    reverseTransfer: jest.fn(async () => ({ id: `trr_${run}_${++n}` })),
    ...over,
  } as unknown as FakeStripe
}

async function makeUser() {
  n += 1
  return prisma.user.create({
    data: { email: `cpo-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'MEMBER' },
    select: { id: true },
  })
}

type Fixture = { coachUserId: string; counselorId: string; profileId: string; productId: string; packageId: string; buyerId: string }

async function makeFixture(opts: { payoutsEnabled?: boolean; deliveryDays?: number | null; published?: boolean } = {}): Promise<Fixture> {
  const { payoutsEnabled = true, deliveryDays = 5, published = true } = opts
  const coach = await makeUser()
  n += 1
  const counselor = await prisma.counselor.create({
    data: {
      userId: coach.id,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `cpo-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
      payoutsEnabled,
      stripeConnectAccountId: `acct_${run}_${n}`,
    },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: coach.id,
      handle: `cpo-${n}-${run}`,
      displayName: 'Coach',
      title: 'T',
      about: 'a',
      isPublished: true,
      counselorId: counselor.id,
    },
    select: { id: true },
  })
  const product = await prisma.coachProduct.create({
    data: {
      profileId: profile.id,
      slug: `p-${n}-${run}`,
      productType: 'ONE_ON_ONE',
      title: TITLE,
      description: 'd',
      visibility: published ? 'PUBLISHED' : 'DRAFT',
      packages: {
        create: [{ tier: 'BASIC', name: 'Basic', priceCents: PRICE, currency: 'USD', deliveryDays }],
      },
    },
    select: { id: true, packages: { select: { id: true } } },
  })
  const buyer = await makeUser()
  return {
    coachUserId: coach.id,
    counselorId: counselor.id,
    profileId: profile.id,
    productId: product.id,
    packageId: product.packages[0].id,
    buyerId: buyer.id,
  }
}

async function checkout(f: Fixture, stripe = fakeStripe(), env: NodeJS.ProcessEnv = process.env) {
  const purchasable = await resolvePurchasable(f.productId, f.packageId, f.buyerId)
  return startProductCheckout({ purchasable, buyerUserId: f.buyerId, buyerEmail: 'b@example.test' }, stripe, env)
}

function paidSession(orderId: string, sessionId: string, over: Record<string, unknown> = {}) {
  return {
    id: sessionId,
    metadata: { type: 'coach_product', orderId },
    amount_subtotal: PRICE,
    amount_total: PRICE,
    total_details: { amount_tax: 0, amount_discount: 0, amount_shipping: 0 },
    currency: 'usd',
    payment_status: 'paid',
    payment_intent: `pi_${orderId}`,
    ...over,
  } as never
}

async function paidOrder(f: Fixture, over: Record<string, unknown> = {}) {
  const { orderId } = await checkout(f)
  const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
  await markOrderPaid(paidSession(orderId, row.stripeCheckoutSessionId!, over))
  return orderId
}

async function deliveredOrder(f: Fixture) {
  const id = await paidOrder(f)
  expect(await coachMove(id, f.coachUserId, 'start')).toBe('ok')
  expect(await coachMove(id, f.coachUserId, 'deliver')).toBe('ok')
  return id
}

const status = async (id: string) => (await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })).status

let f: Fixture

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(async () => {
  notify.mockReset()
  f = await makeFixture()
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('resolvePurchasable', () => {
  it('refuses an unpublished product, another product package, and the coach herself', async () => {
    const draft = await makeFixture({ published: false })
    await expect(resolvePurchasable(draft.productId, draft.packageId, draft.buyerId)).rejects.toMatchObject({ status: 404 })
    const other = await makeFixture()
    await expect(resolvePurchasable(f.productId, other.packageId, f.buyerId)).rejects.toMatchObject({ status: 404 })
    await expect(resolvePurchasable(f.productId, f.packageId, f.coachUserId)).rejects.toMatchObject({ status: 400 })
  })

  it('needs no bank account to sell: a coach before payout onboarding can be bought from', async () => {
    // Owner decision 2026-10-14: the order is released into the coach's
    // wallet; only a withdrawal from the wallet needs a payout account.
    const unpaid = await makeFixture({ payoutsEnabled: false })
    await expect(resolvePurchasable(unpaid.productId, unpaid.packageId, unpaid.buyerId)).resolves.toMatchObject({ counselorId: unpaid.counselorId })
  })

  it('REGRESSION: refuses when the coach has no MyVow account to credit', async () => {
    const orphan = await makeFixture()
    await prisma.counselor.update({ where: { id: orphan.counselorId }, data: { userId: null } })
    await expect(resolvePurchasable(orphan.productId, orphan.packageId, orphan.buyerId)).rejects.toMatchObject({ status: 409 })
  })
})

describe('startProductCheckout', () => {
  it('freezes the take, snapshots the package, and never sends the title to Stripe', async () => {
    const stripe = fakeStripe()
    const { orderId, checkoutUrl } = await checkout(f, stripe)
    expect(checkoutUrl).toBe('https://checkout.stripe.test/c')
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
    const bps = await activePlatformFeeBps(f.counselorId)
    expect(row).toMatchObject({
      status: 'PENDING',
      grossCents: PRICE,
      currency: 'USD',
      platformFeeBps: bps,
      platformTakeCents: Math.floor((PRICE * bps) / 10_000),
      titleSnapshot: TITLE,
      counselorId: f.counselorId,
    })
    expect(row.packageSnapshot).toMatchObject({ tier: 'BASIC', priceCents: PRICE, deliveryDays: 5 })
    const params = stripe.createCheckoutSession.mock.calls[0][0]
    expect(JSON.stringify(params)).not.toMatch(/affair/i)
    expect(params.line_items[0].price_data.product_data.name).toBe('MyVow service')
    expect(params.payment_intent_data.statement_descriptor_suffix).toBe('SERVICE')
    expect(params.metadata).toEqual({ type: 'coach_product', orderId })
    // Stripe Tax is on by default (owner decision 2026-10-14).
    expect(params.automatic_tax).toEqual({ enabled: true })
  })

  it('asks Stripe Tax to add tax ON TOP of the price when enabled', async () => {
    const stripe = fakeStripe()
    await checkout(f, stripe, { ...process.env, STRIPE_TAX_ENABLED: 'true' })
    const params = stripe.createCheckoutSession.mock.calls[0][0]
    expect(params.automatic_tax).toEqual({ enabled: true })
    expect(params.line_items[0].price_data.tax_behavior).toBe('exclusive')
    expect(params.line_items[0].price_data.unit_amount).toBe(PRICE)
  })

  it('STRIPE_TAX_ENABLED=false turns Stripe Tax off', async () => {
    const stripe = fakeStripe()
    await checkout(f, stripe, { ...process.env, STRIPE_TAX_ENABLED: 'false' })
    expect(stripe.createCheckoutSession.mock.calls[0][0].automatic_tax).toBeUndefined()
  })

  it('a failed Stripe call leaves no PENDING order behind', async () => {
    const stripe = fakeStripe({ createCheckoutSession: jest.fn(async () => { throw new Error('stripe down') }) })
    await expect(checkout(f, stripe)).rejects.toThrow('stripe down')
    const rows = await prisma.coachProductOrder.findMany({ where: { productId: f.productId } })
    expect(rows.map((r) => r.status)).toEqual(['CANCELLED'])
  })
})

describe('markOrderPaid / markOrderExpired', () => {
  it('marks PAID with dueAt from the package, and tells the coach', async () => {
    const { orderId } = await checkout(f)
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
    const now = new Date('2026-10-13T12:00:00Z')
    expect(await markOrderPaid(paidSession(orderId, row.stripeCheckoutSessionId!), now)).toEqual({ updated: true })
    const paid = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
    expect(paid.status).toBe('PAID')
    expect(paid.dueAt?.getTime()).toBe(now.getTime() + 5 * DAY)
    expect(paid.stripePaymentIntentId).toBe(`pi_${orderId}`)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: f.coachUserId }))
  })

  it('REGRESSION: a redelivered webhook changes one row once', async () => {
    const { orderId } = await checkout(f)
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
    const session = paidSession(orderId, row.stripeCheckoutSessionId!)
    expect(await markOrderPaid(session)).toEqual({ updated: true })
    const first = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
    expect(await markOrderPaid(session)).toEqual({ updated: false })
    const second = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
    expect(second.paidAt?.getTime()).toBe(first.paidAt?.getTime())
  })

  it('refuses a session whose amount or currency does not match', async () => {
    const { orderId } = await checkout(f)
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: orderId } })
    expect(await markOrderPaid(paidSession(orderId, row.stripeCheckoutSessionId!, { amount_subtotal: 100, amount_total: 100 }))).toEqual({ updated: false })
    expect(await markOrderPaid(paidSession(orderId, row.stripeCheckoutSessionId!, { currency: 'eur' }))).toEqual({ updated: false })
    expect(await markOrderPaid(paidSession(orderId, 'cs_someone_else'))).toEqual({ updated: false })
    expect(await status(orderId)).toBe('PENDING')
  })

  it('records tax added on top of the price', async () => {
    const id = await paidOrder(f, { amount_total: PRICE + 2_400, total_details: { amount_tax: 2_400 } })
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('PAID')
    expect(row.taxCents).toBe(2_400)
    expect(row.grossCents).toBe(PRICE)
  })

  it('an expired checkout cancels a PENDING order and nothing else', async () => {
    const { orderId } = await checkout(f)
    await markOrderExpired({ id: 'cs', metadata: { orderId } } as never)
    expect(await status(orderId)).toBe('CANCELLED')
    const paid = await paidOrder(f)
    await markOrderExpired({ id: 'cs', metadata: { orderId: paid } } as never)
    expect(await status(paid)).toBe('PAID')
  })
})

describe('delivery', () => {
  it('walks PAID -> DELIVERING -> DELIVERED -> ACCEPTED and starts the hold', async () => {
    const id = await deliveredOrder(f)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: f.buyerId }))
    const now = new Date()
    expect(await buyerMove(id, f.buyerId, 'accept', now)).toBe('ok')
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('ACCEPTED')
    expect(row.transferAfter?.getTime()).toBe(now.getTime() + 7 * DAY)
  })

  it('REGRESSION: another coach or another buyer gets not_found and moves nothing', async () => {
    const id = await paidOrder(f)
    const other = await makeFixture()
    expect(await coachMove(id, other.coachUserId, 'start')).toBe('not_found')
    expect(await buyerMove(id, other.buyerId, 'accept')).toBe('not_found')
    expect(await coachMove('not-a-uuid', f.coachUserId, 'start')).toBe('not_found')
    expect(await status(id)).toBe('PAID')
  })

  it('an out-of-order move is a conflict', async () => {
    const id = await paidOrder(f)
    expect(await coachMove(id, f.coachUserId, 'deliver')).toBe('conflict')
    expect(await buyerMove(id, f.buyerId, 'accept')).toBe('conflict')
    const { orderId: pending } = await checkout(f)
    expect(await coachMove(pending, f.coachUserId, 'start')).toBe('conflict')
  })

  it('REGRESSION: a buyer can send a delivery back once, not twice', async () => {
    const id = await deliveredOrder(f)
    expect(await buyerMove(id, f.buyerId, 'send_back')).toBe('ok')
    expect(await status(id)).toBe('DELIVERING')
    expect(await coachMove(id, f.coachUserId, 'deliver')).toBe('ok')
    expect(await buyerMove(id, f.buyerId, 'send_back')).toBe('conflict')
    expect(await status(id)).toBe('DELIVERED')
  })
})

describe('runProductOrderSweep', () => {
  it('accepts a delivery the buyer never answered, after the window', async () => {
    const id = await deliveredOrder(f)
    const later = new Date(Date.now() + 4 * DAY)
    const res = await runProductOrderSweep(fakeStripe(), { now: later })
    expect(res.autoAccepted).toBeGreaterThanOrEqual(1)
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('ACCEPTED')
    expect(row.transferredAt).toBeNull()
  })

  it('releases gross - take - actual fee into the coach wallet after the hold, once', async () => {
    const id = await deliveredOrder(f)
    await buyerMove(id, f.buyerId, 'accept')
    const stripe = fakeStripe()
    const later = new Date(Date.now() + 8 * DAY)
    await runProductOrderSweep(stripe, { now: later })
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })
    expect(row.processorFeeCents).toBe(900)
    expect(row.coachPayoutCents).toBe(PRICE - row.platformTakeCents - 900)
    expect(row.transferredAt).not.toBeNull()
    // Never straight to a bank (owner decision 2026-10-14).
    expect(row.stripeTransferId).toBeNull()
    const credits = () => prisma.shopSellerLedgerEntry.findMany({ where: { sourceRef: `coach-order:${id}` } })
    expect(await credits()).toEqual([
      expect.objectContaining({ sellerUserId: f.coachUserId, kind: 'SERVICE_EARNING', amountCents: row.coachPayoutCents, walletKind: 'FIAT' }),
    ])

    // A second run finds nothing left to release for this order.
    await runProductOrderSweep(stripe, { now: later })
    expect(await credits()).toHaveLength(1)
  })

  it('REGRESSION: refuses to pay while the processor fee is unknown', async () => {
    const id = await deliveredOrder(f)
    await buyerMove(id, f.buyerId, 'accept')
    const stripe = fakeStripe({ settledProcessorFee: jest.fn(async () => ({ status: 'pending', reason: 'not settled yet' })) })
    await runProductOrderSweep(stripe, { now: new Date(Date.now() + 8 * DAY) })
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })
    expect(row.transferredAt).toBeNull()
    expect(row.coachPayoutCents).toBeNull()
    expect(row.lastTransferError).toMatch(/pending/)
    expect(await prisma.shopSellerLedgerEntry.count({ where: { sourceRef: `coach-order:${id}` } })).toBe(0)
  })

  it('REGRESSION: tax added on top does not change the coach payout', async () => {
    // Guard against a later reader implementing tax as a third deduction.
    const id = await paidOrder(f, { amount_total: PRICE + 2_400, total_details: { amount_tax: 2_400 } })
    await coachMove(id, f.coachUserId, 'start')
    await coachMove(id, f.coachUserId, 'deliver')
    await buyerMove(id, f.buyerId, 'accept')
    const stripe = fakeStripe({
      settledProcessorFee: jest.fn(async () => ({
        status: 'settled',
        feeCents: 900,
        feeCurrency: 'usd',
        chargeAmountCents: PRICE + 2_400,
        chargeCurrency: 'usd',
        feeRef: 'txn_tax',
      })),
    })
    await runProductOrderSweep(stripe, { now: new Date(Date.now() + 8 * DAY) })
    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })
    expect(row.coachPayoutCents).toBe(PRICE - row.platformTakeCents - 900)
  })

  /**
   * One order that throws rather than deferring must not cost the others their
   * payout -- settleDueCourseSales already wraps each sale this way, and this
   * sweep shares its cron route, so an unguarded throw here used to take the
   * course half of that run down with it as well.
   *
   * The failure has to be injected somewhere payOne does NOT already catch. It
   * wraps `settledProcessorFee` in its own try/catch and turns a throw there
   * into a deferral, so stubbing Stripe to throw exercises the deferral path
   * and leaves `failed` at 0. What is genuinely uncaught is the counselor
   * lookup, the release transaction, and `defer`'s own write -- so this spies
   * `prisma.coachProductOrder.update`, the single statement inside `defer`,
   * and throws for the stuck order only. That reproduces "a failed defer()
   * update", which is the example the production comment names.
   */
  it('carries on after one order throws, and logs its cause', async () => {
    const stuck = await deliveredOrder(f)
    await buyerMove(stuck, f.buyerId, 'accept')
    const other = await makeFixture()
    const healthy = await deliveredOrder(other)
    await buyerMove(healthy, other.buyerId, 'accept')

    // Route the stuck order into defer(), which is where the write below is.
    const stuckSession = (await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: stuck } })).stripeCheckoutSessionId
    const stripe = fakeStripe()
    stripe.settledProcessorFee.mockImplementation(async (sessionId: string) => {
      if (sessionId === stuckSession) throw new Error('Stripe refused, so this order defers')
      return { status: 'settled', feeCents: 900, feeCurrency: 'usd', chargeAmountCents: PRICE, chargeCurrency: 'usd', feeRef: 'txn_1' }
    })

    // ... and make defer()'s own write fail for it, which payOne does not catch.
    const realUpdate = prisma.coachProductOrder.update.bind(prisma.coachProductOrder)
    const update = jest
      .spyOn(prisma.coachProductOrder, 'update')
      .mockImplementation((async (args: { where?: { id?: string } }) => {
        if (args?.where?.id === stuck) throw new Error('could not record the deferral')
        return realUpdate(args as never)
      }) as never)
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = await runProductOrderSweep(stripe, { now: new Date(Date.now() + 8 * DAY) })

    update.mockRestore()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
    expect(res.failed).toBeGreaterThanOrEqual(1)
    // The healthy order was still released, whichever order the sweep saw first.
    expect((await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: healthy } })).transferredAt).not.toBeNull()
    expect((await prisma.coachProductOrder.findUniqueOrThrow({ where: { id: stuck } })).transferredAt).toBeNull()
    // Two full checkout-to-accept fixtures, so longer than the 5s default.
  }, 30_000)

  it('the payout never goes below zero', () => {
    expect(productPayoutCents({ grossCents: 100, platformTakeCents: 17 }, 500)).toBe(0)
  })
})

describe('refundOrder', () => {
  it('before payout: a plain refund', async () => {
    const id = await paidOrder(f)
    const stripe = fakeStripe()
    expect(await refundOrder(id, stripe)).toEqual({ status: 'REFUNDED' })
    expect(stripe.reverseTransfer).not.toHaveBeenCalled()
    expect(stripe.createRefund).toHaveBeenCalledWith({ payment_intent: `pi_${id}` }, `coach-product-refund-${id}`)
    expect(await status(id)).toBe('REFUNDED')
    // Idempotent.
    expect(await refundOrder(id, stripe)).toEqual({ status: 'REFUNDED' })
    expect(stripe.createRefund).toHaveBeenCalledTimes(1)
  })

  it('after release: takes the earning back from the wallet, once', async () => {
    const id = await deliveredOrder(f)
    await buyerMove(id, f.buyerId, 'accept')
    const stripe = fakeStripe()
    await runProductOrderSweep(stripe, { now: new Date(Date.now() + 8 * DAY) })
    const paid = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })
    await refundOrder(id, stripe)
    expect(stripe.reverseTransfer).not.toHaveBeenCalled()
    const entries = await prisma.shopSellerLedgerEntry.findMany({ where: { sourceRef: `coach-order:${id}` }, orderBy: { createdAt: 'asc' } })
    expect(entries.map((e) => [e.kind, e.amountCents])).toEqual([
      ['SERVICE_EARNING', paid.coachPayoutCents],
      ['EARNING_REVERSAL', -(paid.coachPayoutCents as number)],
    ])
    expect(await status(id)).toBe('REFUNDED')
  })

  it('refuses an unpaid order', async () => {
    const { orderId } = await checkout(f)
    await expect(refundOrder(orderId, fakeStripe())).rejects.toMatchObject({ status: 409 })
  })

  /**
   * The race a status-only WHERE cannot catch, and the mirror of the one
   * refundSale already recovers from (src/lib/course-builder/sales.ts).
   *
   * Releasing a coach-product order does not change its status: payOne claims
   * on (ACCEPTED, transferredAt null) and only sets transferredAt. So if the
   * hourly sweep releases the order between the refund's read and its write, a
   * WHERE naming the status alone still matches, the order ends REFUNDED, and
   * the coach keeps an unreversed SERVICE_EARNING credit: buyer refunded and
   * coach paid, silently. The sweep is run here from inside the Stripe refund
   * call, which is exactly where it would land.
   */
  it('recovers when the sweep releases the order between the refund read and the write', async () => {
    const id = await deliveredOrder(f)
    await buyerMove(id, f.buyerId, 'accept')
    const released = new Date(Date.now() + 8 * DAY)
    const stripe = fakeStripe({
      createRefund: jest.fn(async () => {
        await runProductOrderSweep(fakeStripe(), { now: released })
        return { id: `re_race_${run}` }
      }),
    })

    expect(await refundOrder(id, stripe)).toEqual({ status: 'REFUNDED' })

    const row = await prisma.coachProductOrder.findUniqueOrThrow({ where: { id } })
    expect(row.status).toBe('REFUNDED')
    expect(row.transferredAt).not.toBeNull()
    const entries = await prisma.shopSellerLedgerEntry.findMany({
      where: { sourceRef: `coach-order:${id}` },
      orderBy: { createdAt: 'asc' },
    })
    // The credit the race created is taken back: the coach keeps nothing.
    expect(entries.map((e) => [e.kind, e.amountCents])).toEqual([
      ['SERVICE_EARNING', row.coachPayoutCents],
      ['EARNING_REVERSAL', -(row.coachPayoutCents as number)],
    ])
  })

  /**
   * The second half of the same stale read: returnChargebackOfUnreleasedSale is
   * only honest for an order that was never credited. On an order released
   * during the race the debit must be kept -- reverseEarning has already netted
   * it against the credit, and giving it back as well would hand the coach
   * money for a sale that was both disputed and refunded.
   */
  it('keeps a card-dispute debit on an order the race released', async () => {
    const id = await deliveredOrder(f)
    await buyerMove(id, f.buyerId, 'accept')
    await prisma.shopSellerLedgerEntry.create({
      data: {
        sellerUserId: f.coachUserId,
        kind: 'CHARGEBACK',
        amountCents: -5_000,
        sourceRef: `chargeback:dp_race_${run}`,
        disputedSaleRef: `coach-order:${id}`,
        availableAt: new Date(Date.now() - DAY),
      },
    })
    const stripe = fakeStripe({
      createRefund: jest.fn(async () => {
        await runProductOrderSweep(fakeStripe(), { now: new Date(Date.now() + 8 * DAY) })
        return { id: `re_race2_${run}` }
      }),
    })

    await refundOrder(id, stripe)

    const reversals = await prisma.shopSellerLedgerEntry.findMany({
      where: { kind: 'CHARGEBACK_REVERSAL', disputedSaleRef: `coach-order:${id}` },
    })
    expect(reversals).toEqual([])
  })
})

describe('the product repository after a sale', () => {
  it('REGRESSION: a sold product cannot be hard-deleted; an unsold one still can', async () => {
    await paidOrder(f)
    await expect(products.deleteProduct(f.profileId, f.productId)).rejects.toMatchObject({ status: 409 })
    const unsold = await makeFixture()
    await checkout(unsold) // an abandoned checkout must not keep it alive
    expect(await products.deleteProduct(unsold.profileId, unsold.productId)).toBe(true)
  })

  it('REGRESSION: editing packages keeps each tier id, so a past order still points at it', async () => {
    await paidOrder(f)
    await products.replacePackages(f.profileId, f.productId, [
      { tier: 'BASIC', name: 'Basic', priceCents: 35_000 },
      { tier: 'PREMIUM', name: 'Premium', priceCents: 90_000 },
    ])
    const pkgs = await prisma.coachProductPackage.findMany({ where: { productId: f.productId } })
    const basic = pkgs.find((p) => p.tier === 'BASIC')!
    expect(basic.id).toBe(f.packageId)
    expect(basic.priceCents).toBe(35_000)
    // The order still says what was bought, at what price.
    const order = await prisma.coachProductOrder.findFirstOrThrow({ where: { productId: f.productId, status: 'PAID' } })
    expect(order.grossCents).toBe(PRICE)
    expect(order.packageSnapshot).toMatchObject({ priceCents: PRICE })
  })
})

describe('storefront events from the money path (spec 6.1)', () => {
  it('records started, succeeded, abandoned and a payment-provider failure for the coach', async () => {
    const kinds = async () =>
      (await prisma.coachStorefrontEvent.findMany({ where: { profileId: f.profileId }, orderBy: { createdAt: 'asc' } })).map(
        (e) => `${e.kind}:${e.targetKey}`
      )
    await paidOrder(f)
    const { orderId } = await checkout(f)
    await markOrderExpired({ id: 'cs', metadata: { orderId } } as never)
    const failing = fakeStripe({ createCheckoutSession: jest.fn(async () => { throw new Error('down') }) })
    await expect(checkout(f, failing)).rejects.toThrow('down')
    const got = await kinds()
    expect(got.filter((k) => k.startsWith('CHECKOUT_STARTED'))).toHaveLength(2)
    expect(got).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^CHECKOUT_SUCCEEDED:product:/),
        expect.stringMatching(/^CHECKOUT_ABANDONED:product:/),
        'CHECKOUT_FAILED:stage:payment-provider',
      ])
    )
  })
})
