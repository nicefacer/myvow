/**
 * The four payment routes that reach a clinical therapist.
 *
 * Opening a CounselingSession was gated; paying one was not. A member could
 * POST /api/counseling/booking with the id of an approved clinical therapist
 * who had never signed a business associate agreement, and the money moved,
 * their email reached the payment gateway, the therapist acquired a paying
 * clinical client, and no privacy notice was ever given. 45 CFR
 * 164.520(c)(2)(i) wants the notice no later than first service delivery, and
 * paying a therapist is first service delivery by any honest reading.
 *
 * These tests drive the real requireClinicalGates through a mocked database
 * rather than mocking the gate itself: what is being pinned is the wiring --
 * that each route actually asks, before it writes anything, and that a
 * pastoral route does not ask at all.
 */
let currentSession: unknown = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

// Counted, not exercised. What matters here is what the route hands the
// recorder -- in particular what it does NOT hand it.
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))

// The money. Every one of these is a durable row plus a checkout; a refused
// request must not reach any of them.
jest.mock('@/lib/escrow/stripe-gateway', () => ({ stripeGateway: { name: 'test-gateway' } }))
jest.mock('@/lib/escrow/ledger', () => ({ createBooking: jest.fn() }))
jest.mock('@/lib/pricing/package-ledger', () => ({ createPackagePurchase: jest.fn() }))
jest.mock('@/lib/pricing/retainer-ledger', () => ({ createRetainer: jest.fn() }))
jest.mock('@/lib/pricing/redeem', () => ({
  resolveDiscount: jest.fn(async () => ({ discountCents: 0, codeId: null, error: null })),
}))

jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    counselor: { findUnique: jest.fn() },
    coachService: { findUnique: jest.fn() },
    escrowTransaction: { count: jest.fn() },
    serviceQuote: { findUnique: jest.fn(), update: jest.fn() },
    disclosureDocument: { findFirst: jest.fn() },
    engagementConsent: { findFirst: jest.fn() },
    businessAssociateAgreement: { findFirst: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { recordFirewallEvent as recordFirewallEventImpl } from '@/lib/firewall-events'
import { createBooking as createBookingImpl } from '@/lib/escrow/ledger'
import { createPackagePurchase as createPackagePurchaseImpl } from '@/lib/pricing/package-ledger'
import { createRetainer as createRetainerImpl } from '@/lib/pricing/retainer-ledger'
import { POST as bookingPOST } from '@/app/api/counseling/booking/route'
import { POST as packagesPOST } from '@/app/api/counseling/packages/route'
import { POST as retainersPOST } from '@/app/api/counseling/retainers/route'
import { POST as quoteAcceptPOST } from '@/app/api/counseling/quotes/[quoteId]/accept/route'

const recordFirewallEvent = recordFirewallEventImpl as jest.Mock
const createBooking = createBookingImpl as unknown as jest.Mock
const createPackagePurchase = createPackagePurchaseImpl as unknown as jest.Mock
const createRetainer = createRetainerImpl as unknown as jest.Mock

/** Clinical, approved, and holds a live signature. The only one who may pay. */
const CLINICAL_SIGNED = '11111111-1111-4111-8111-111111111111'
/** Clinical, approved, credentialed, and has never signed. */
const CLINICAL_UNSIGNED = '22222222-2222-4222-8222-222222222222'
/** Not a covered-entity relationship. Nothing here applies to them. */
const PASTORAL = '33333333-3333-4333-8333-333333333333'

const SUBJECT = 'subj-gate-1'
const QUOTE_ID = '44444444-4444-4444-8444-444444444444'

const COUNSELORS: Record<string, { providerType: string; firstName: string; lastName: string }> = {
  [CLINICAL_SIGNED]: { providerType: 'CLINICAL_THERAPIST', firstName: 'Ada', lastName: 'Signed' },
  [CLINICAL_UNSIGNED]: {
    providerType: 'CLINICAL_THERAPIST',
    firstName: 'Bea',
    lastName: 'Unsigned',
  },
  [PASTORAL]: { providerType: 'PASTORAL_COACH', firstName: 'Cal', lastName: 'Coach' },
}

const SIGNED = new Set([CLINICAL_SIGNED])

/** The member has read the notice. Flipped per test. */
let nppAcknowledged = false

function json(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/**
 * One call per route, in the shape that would otherwise succeed. Each returns
 * the response plus the ledger mock that must not have been touched, so the
 * table-driven cases below can assert both without four copies.
 */
const ROUTES = [
  {
    name: 'booking',
    route: 'counseling/booking',
    ledger: () => createBooking,
    call: (counselorId: string) =>
      bookingPOST(
        json('http://localhost/api/counseling/booking', { counselorId, serviceId: 'svc-fixed' })
      ),
  },
  {
    name: 'packages',
    route: 'counseling/packages',
    ledger: () => createPackagePurchase,
    call: (counselorId: string) =>
      packagesPOST(
        json('http://localhost/api/counseling/packages', { counselorId, serviceId: 'svc-package' })
      ),
  },
  {
    name: 'retainers',
    route: 'counseling/retainers',
    ledger: () => createRetainer,
    call: (counselorId: string) =>
      retainersPOST(
        json('http://localhost/api/counseling/retainers', {
          counselorId,
          serviceId: 'svc-retainer',
          acknowledgedAutoRenewal: true,
        })
      ),
  },
  {
    name: 'quote acceptance',
    route: 'counseling/quotes/accept',
    ledger: () => createBooking,
    call: (counselorId: string) => {
      ;(prisma.serviceQuote.findUnique as jest.Mock).mockResolvedValue({
        id: QUOTE_ID,
        status: 'SENT',
        expiresAt: new Date(Date.now() + 86_400_000),
        subjectId: SUBJECT,
        counselorId,
        title: 'Bespoke work',
        amountCents: 12_000,
        currency: 'USD',
      })
      return quoteAcceptPOST(
        json(`http://localhost/api/counseling/quotes/${QUOTE_ID}/accept`, {}),
        { params: Promise.resolve({ quoteId: QUOTE_ID }) }
      )
    },
  },
] as const

const SERVICES: Record<string, Record<string, unknown>> = {
  'svc-fixed': {
    id: 'svc-fixed',
    title: 'One session',
    priceCents: 12_000,
    currency: 'USD',
    pricingModel: 'FIXED',
    minPriceCents: null,
    maxPriceCents: null,
    introPerClientLimit: 1,
  },
  'svc-package': {
    id: 'svc-package',
    title: 'Six sessions',
    priceCents: 60_000,
    currency: 'USD',
    pricingModel: 'PACKAGE',
    packageSessionCount: 6,
  },
  'svc-retainer': {
    id: 'svc-retainer',
    title: 'Monthly',
    priceCents: 30_000,
    currency: 'USD',
    pricingModel: 'RETAINER',
  },
}

// The gate logs a counselor id on a BAA refusal. Deliberate; silenced so it
// does not read as a broken suite.
let logged: jest.SpyInstance
afterEach(() => logged.mockRestore())

beforeEach(() => {
  jest.clearAllMocks()
  logged = jest.spyOn(console, 'error').mockImplementation(() => {})
  nppAcknowledged = false
  currentSession = { user: { email: 'member@test.invalid' } }
  ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ subjectId: SUBJECT })
  ;(prisma.counselor.findUnique as jest.Mock).mockImplementation(
    async ({ where }: { where: { id: string } }) => COUNSELORS[where.id] ?? null
  )
  ;(prisma.coachService.findUnique as jest.Mock).mockImplementation(
    async ({ where }: { where: { id: string } }) => SERVICES[where.id] ?? null
  )
  ;(prisma.escrowTransaction.count as jest.Mock).mockResolvedValue(0)
  ;(prisma.serviceQuote.update as jest.Mock).mockResolvedValue({})
  ;(prisma.disclosureDocument.findFirst as jest.Mock).mockImplementation(
    async ({ where }: { where: { kind: string } }) => ({ id: `doc-${where.kind}` })
  )
  // Nothing acknowledged unless a test says so. This is what makes the
  // pastoral case a real test: a gate that ran unconditionally would find
  // nothing here and refuse a lane HIPAA never reaches.
  ;(prisma.engagementConsent.findFirst as jest.Mock).mockImplementation(async () =>
    nppAcknowledged ? { id: 'npp-ack-1' } : null
  )
  // Answers for the counterparty in the where clause, never true for
  // everybody -- answering true for everybody is the exact bug hasLiveBaa's
  // sole-counterparty guard exists to prevent.
  ;(prisma.businessAssociateAgreement.findFirst as jest.Mock).mockImplementation(
    async ({ where }: { where: { counselorId?: string } }) =>
      where.counselorId && SIGNED.has(where.counselorId) ? { id: 'baa-1' } : null
  )
  createBooking.mockResolvedValue({ escrowId: 'esc-1', checkoutUrl: 'https://pay.test/1' })
  createPackagePurchase.mockResolvedValue({
    purchaseId: 'pkg-1',
    checkoutUrl: 'https://pay.test/2',
  })
  createRetainer.mockResolvedValue({ subscriptionId: 'sub-1', checkoutUrl: 'https://pay.test/3' })
})

describe.each(ROUTES)('POST $name and the clinical gates', (spec) => {
  const ledger = () => spec.ledger()

  it('refuses a clinical therapist when the member has not read the notice', async () => {
    const res = await spec.call(CLINICAL_UNSIGNED)

    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toMatchObject({ code: 'NPP_REQUIRED' })
    // The refusal is worth nothing if the money moved anyway.
    expect(ledger()).not.toHaveBeenCalled()
  })

  // The acknowledgement goes on file first so this can only fail for the
  // reason it names: with nothing acknowledged the notice gate fires first and
  // a green assertion would say nothing about the agreement at all.
  it('refuses a clinical therapist with no live business associate agreement', async () => {
    nppAcknowledged = true

    const res = await spec.call(CLINICAL_UNSIGNED)

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ code: 'BAA_REQUIRED' })
    expect(ledger()).not.toHaveBeenCalled()
  })

  // Pastoral coaching is not a covered-entity relationship. Gating it would
  // misstate the law to the member and stop a lane HIPAA never reaches.
  it('does not gate a pastoral coach', async () => {
    const res = await spec.call(PASTORAL)

    expect(res.status).toBe(201)
    expect(ledger()).toHaveBeenCalledTimes(1)
    expect(prisma.businessAssociateAgreement.findFirst).not.toHaveBeenCalled()
    expect(recordFirewallEvent).not.toHaveBeenCalled()
  })

  // The mirror of the two refusals: the gate must also get out of the way once
  // both are satisfied. Without this, a gate broken to refuse everybody leaves
  // every other test in this file green while every clinical payment fails.
  it('lets a clinical therapist through once both are satisfied', async () => {
    nppAcknowledged = true

    const res = await spec.call(CLINICAL_SIGNED)

    expect(res.status).toBe(201)
    expect(ledger()).toHaveBeenCalledTimes(1)
  })

  it('counts the notice refusal against this route', async () => {
    await spec.call(CLINICAL_UNSIGNED)

    expect(recordFirewallEvent).toHaveBeenCalledTimes(1)
    expect(recordFirewallEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        verdictKind: 'NPP_REQUIRED',
        ruleId: 'clinical-npp-gate',
        route: spec.route,
      })
    )
  })

  it('counts the agreement refusal against this route', async () => {
    nppAcknowledged = true

    await spec.call(CLINICAL_UNSIGNED)

    expect(recordFirewallEvent).toHaveBeenCalledTimes(1)
    expect(recordFirewallEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        verdictKind: 'BAA_REQUIRED',
        ruleId: 'clinical-baa-gate',
        route: spec.route,
      })
    )
  })

  // FirewallEvent has no counselor column and is not a clinical table. A
  // member's subjectId sitting beside their therapist's id -- in ruleId, or
  // anywhere else on the row -- would re-link the two in exactly the place the
  // pseudonym exists to keep them apart. The id belongs in the log line.
  it('never puts the counselor id on the event', async () => {
    nppAcknowledged = true

    await spec.call(CLINICAL_UNSIGNED)

    const event = recordFirewallEvent.mock.calls[0][0]
    expect(JSON.stringify(event)).not.toContain(CLINICAL_UNSIGNED)
    expect(event.subjectId).toBe(SUBJECT)
  })

  // Whose paperwork is outstanding is not the member's to know and is not
  // something they can act on.
  it('never names the counselor in what the member is shown', async () => {
    nppAcknowledged = true

    const payload = await (await spec.call(CLINICAL_UNSIGNED)).json()

    expect(JSON.stringify(payload)).not.toContain(CLINICAL_UNSIGNED)
    expect(JSON.stringify(payload)).not.toMatch(/business associate/i)
  })

  it('keeps the counselor id in the log, where an operator can chase it', async () => {
    nppAcknowledged = true

    await spec.call(CLINICAL_UNSIGNED)

    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining('no live BAA'),
      expect.objectContaining({ counselorId: CLINICAL_UNSIGNED })
    )
  })
})

/**
 * The quote route takes its counselor from the quote row, never the request,
 * so a member cannot aim the gate at a counselor who is not the one they are
 * about to pay.
 */
describe('POST quote acceptance', () => {
  it('gates the counselor named on the quote, not one supplied in the body', async () => {
    ;(prisma.serviceQuote.findUnique as jest.Mock).mockResolvedValue({
      id: QUOTE_ID,
      status: 'SENT',
      expiresAt: new Date(Date.now() + 86_400_000),
      subjectId: SUBJECT,
      counselorId: CLINICAL_UNSIGNED,
      title: 'Bespoke work',
      amountCents: 12_000,
      currency: 'USD',
    })
    nppAcknowledged = true

    const res = await quoteAcceptPOST(
      json(`http://localhost/api/counseling/quotes/${QUOTE_ID}/accept`, {
        counselorId: PASTORAL,
      }),
      { params: Promise.resolve({ quoteId: QUOTE_ID }) }
    )

    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ code: 'BAA_REQUIRED' })
    expect(createBooking).not.toHaveBeenCalled()
    // The quote must not be marked accepted either: a row saying the member
    // accepted, with no escrow behind it, is a quote nobody can pay again.
    expect(prisma.serviceQuote.update).not.toHaveBeenCalled()
  })
})
