/**
 * @jest-environment node
 */

/**
 * Slice 25c against a real Postgres: a coach posts programs and events. Free
 * listings go live on approval; paid ones go live after the admin-set listing
 * fee is paid, settled against the fee frozen at checkout.
 *
 * Stripe and notifications are mocked; everything else is real. Run
 * `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()
delete process.env.TOGETHER_API_KEY

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/notifications/notify', () => ({
  notify: jest.fn(async () => undefined),
  notifyMany: jest.fn(async () => undefined),
}))
jest.mock('@/lib/stripe', () => ({
  ...jest.requireActual('@/lib/stripe'),
  createOneTimeCheckout: jest.fn(async () => ({ id: 'cs_test_listing', url: 'https://checkout.stripe.test/listing' })),
}))
// The contact-details gate is exercised in its own suite; here every member has them.
jest.mock('@/lib/contact-details-guard', () => ({ requireContactDetails: jest.fn(async () => null) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { createOneTimeCheckout } = require('@/lib/stripe')
const { notify } = require('@/lib/notifications/notify')
const { POST: createListingRoute, GET: listMine } = require('@/app/api/promotions/route')
const { PATCH: editListing } = require('@/app/api/promotions/[id]/route')
const { POST: decide } = require('@/app/api/admin/promotions/[id]/route')
const { POST: checkout } = require('@/app/api/checkout/route')
const { GET: getFees, PUT: putFee } = require('@/app/api/admin/listing-fees/route')
const { POST: register } = require('@/app/api/events/[id]/register/route')
const { handleCheckoutCompleted, settleListingFee } = require('@/lib/stripe-checkout')
const { listPublishedPrograms, listUpcomingEvents } = require('@/lib/listings/directory')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: string) {
  n += 1
  return prisma.user.create({
    data: { email: `listing-${role.toLowerCase()}-${n}-${run}@test.invalid`, firstName: 'L', lastName: 'T', role: role as never },
    select: { id: true, email: true },
  })
}
const as = (u: { id: string; email: string }) => {
  currentSession = { user: { id: u.id, email: u.email } }
}
const json = (url: string, method: string, body?: unknown) =>
  new Request(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }) as any
const params = (id: string) => ({ params: Promise.resolve({ id }) })

const future = (days: number, hours = 0) => new Date(Date.now() + days * 86_400_000 + hours * 3_600_000).toISOString()

async function submit(body: Record<string, unknown>) {
  const res = await createListingRoute(json('http://localhost/api/promotions', 'POST', body))
  return { status: res.status, body: await res.json() }
}
async function approve(id: string) {
  const res = await decide(json('http://localhost/api/admin/promotions/x', 'POST', { decision: 'APPROVE' }), params(id))
  return { status: res.status, body: await res.json() }
}

let coach: { id: string; email: string }
let admin: { id: string; email: string }

beforeAll(async () => {
  const rows: any = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
  coach = await makeUser('COACH')
  admin = await makeUser('ADMIN')
  // Start from no fees: each test sets what it needs.
  await prisma.listingFee.deleteMany({})
})
beforeEach(() => {
  currentSession = null
  jest.clearAllMocks()
})

describe('free listings', () => {
  it('a free program goes live on approval with no payment, and appears on /programs', async () => {
    as(coach)
    const { status, body } = await submit({
      entityType: 'PROGRAM',
      title: `Healing after betrayal ${run}`,
      description: 'An eight-week program for wives rebuilding trust.',
      deliveryMode: 'ONLINE',
      scheduleText: '8 weeks, Tuesday evenings',
      isFree: true,
    })
    expect(status).toBe(201)
    const promotion = body.promotion
    expect(promotion.status).toBe('PENDING')
    expect((await prisma.programListing.findUniqueOrThrow({ where: { id: promotion.entityId } })).status).toBe('PENDING_APPROVAL')
    expect((await listPublishedPrograms()).some((p: any) => p.id === promotion.entityId)).toBe(false)

    as(admin)
    const decided = await approve(promotion.id)
    expect(decided.status).toBe(200)
    expect(decided.body.promotion.status).toBe('LIVE')
    const listing = await prisma.programListing.findUniqueOrThrow({ where: { id: promotion.entityId } })
    expect(listing).toMatchObject({ status: 'PUBLISHED', isFree: true, priceCents: 0 })
    expect((await listPublishedPrograms()).some((p: any) => p.id === promotion.entityId)).toBe(true)
    expect(createOneTimeCheckout).not.toHaveBeenCalled()

    // The coach is told it is live, not asked to pay.
    const toCoach = notify.mock.calls.map((c: any[]) => c[0]).find((x: any) => x.userId === coach.id)
    expect(toCoach).toMatchObject({ category: 'approvals', title: 'Your listing is live' })
  })

  it('a free event goes live on approval and is listed and open for free registration', async () => {
    as(coach)
    const { body } = await submit({
      entityType: 'EVENT',
      title: `Couples evening ${run}`,
      description: 'An evening of prayer and conversation.',
      startDate: future(10),
      endDate: future(10, 2),
      location: 'Online',
    })
    as(admin)
    expect((await approve(body.promotion.id)).body.promotion.status).toBe('LIVE')
    const event = await prisma.event.findUniqueOrThrow({ where: { id: body.promotion.entityId } })
    expect(event).toMatchObject({ status: 'PUBLISHED', isFree: true, submittedByUserId: coach.id })
    expect((await listUpcomingEvents()).some((e: any) => e.id === event.id)).toBe(true)

    const attendee = await makeUser('MEMBER')
    as(attendee)
    const res = await register(json('http://localhost/x', 'POST', {}), params(event.id))
    expect(res.status).toBe(201)
    expect((await res.json()).requiresPayment).toBe(false)
  })
})

describe('paid listings', () => {
  it('waits for the listing fee, refuses checkout until a fee is set, then goes live on a matching payment', async () => {
    as(coach)
    const { body } = await submit({
      entityType: 'PROGRAM',
      title: `Marriage intensive ${run}`,
      description: 'Twelve weeks of guided restoration work.',
      isFree: false,
      price: '299.00',
    })
    const id = body.promotion.id
    expect(body.promotion.details).toMatchObject({ isFree: false, priceCents: 29900 })

    as(admin)
    const decided = await approve(id)
    expect(decided.body.promotion.status).toBe('APPROVED')
    expect((await prisma.programListing.findUniqueOrThrow({ where: { id: body.promotion.entityId } })).status).toBe('PENDING_APPROVAL')

    // No fee configured yet: the member is told, nothing is invented.
    as(coach)
    let res = await checkout(json('http://localhost/api/checkout', 'POST', { type: 'listing', promotionRequestId: id }))
    expect(res.status).toBe(409)
    expect(createOneTimeCheckout).not.toHaveBeenCalled()

    // The admin sets the program listing fee.
    as(admin)
    res = await putFee(json('http://localhost/api/admin/listing-fees', 'PUT', { entityType: 'PROGRAM', priceCents: 2500, isActive: true }))
    expect(res.status).toBe(200)

    // Another member cannot pay for (or see) someone else's listing.
    const stranger = await makeUser('MEMBER')
    as(stranger)
    res = await checkout(json('http://localhost/api/checkout', 'POST', { type: 'listing', promotionRequestId: id }))
    expect(res.status).toBe(404)

    as(coach)
    res = await checkout(json('http://localhost/api/checkout', 'POST', { type: 'listing', promotionRequestId: id }))
    expect(res.status).toBe(200)
    const call = createOneTimeCheckout.mock.calls[0][0]
    expect(call).toMatchObject({ lineItemName: 'MyVow listings', amount: 25, metadata: { type: 'listing_fee', promotionRequestId: id } })
    // The title the coach wrote never reaches Stripe.
    expect(JSON.stringify(call)).not.toContain('Marriage intensive')
    const frozen = await prisma.promotionRequest.findUniqueOrThrow({ where: { id } })
    expect(frozen).toMatchObject({ listingFeeCents: 2500, listingFeeCurrency: 'USD', status: 'APPROVED' })

    // A later price change does not move what this listing owes.
    as(admin)
    await putFee(json('http://localhost/api/admin/listing-fees', 'PUT', { entityType: 'PROGRAM', priceCents: 9900, isActive: true }))

    // A charge that does not match the frozen fee is refused.
    const session = (amount: number) => ({
      id: 'cs_test_listing',
      metadata: { type: 'listing_fee', promotionRequestId: id },
      amount_total: amount,
      currency: 'usd',
      payment_status: 'paid',
    })
    await handleCheckoutCompleted('listing_fee', session(9900))
    expect((await prisma.promotionRequest.findUniqueOrThrow({ where: { id } })).status).toBe('APPROVED')

    // An unpaid (delayed) completion does nothing yet.
    expect(await settleListingFee({ ...session(2500), payment_status: 'unpaid' })).toBe(false)

    await handleCheckoutCompleted('listing_fee', session(2500))
    const live = await prisma.promotionRequest.findUniqueOrThrow({ where: { id } })
    expect(live.status).toBe('LIVE')
    expect(live.listingPaidAt).not.toBeNull()
    expect((await prisma.programListing.findUniqueOrThrow({ where: { id: live.entityId } })).status).toBe('PUBLISHED')

    // Redelivery is a no-op.
    expect(await settleListingFee(session(2500))).toBe(false)
  })

  it('a paid member event cannot sell tickets on MyVow yet', async () => {
    as(coach)
    const { body } = await submit({
      entityType: 'EVENT',
      title: `Paid workshop ${run}`,
      description: 'A paid half-day workshop.',
      startDate: future(12),
      endDate: future(12, 3),
      isFree: false,
      price: '40',
    })
    // Publish it directly to test the ticket guard in isolation.
    await prisma.event.update({ where: { id: body.promotion.entityId }, data: { status: 'PUBLISHED' } })
    const event = await prisma.event.findUniqueOrThrow({ where: { id: body.promotion.entityId } })
    expect(JSON.parse(event.ticketTiers!)).toEqual([{ name: 'General admission', price: 40 }])

    const attendee = await makeUser('MEMBER')
    as(attendee)
    const res = await register(json('http://localhost/x', 'POST', {}), params(event.id))
    expect(res.status).toBe(409)
    expect(await prisma.eventRegistration.count({ where: { eventId: event.id } })).toBe(0)
  })
})

describe('editing and deciding', () => {
  it('changes requested -> the owner edits and resubmits; a stranger gets a 404; a live listing cannot be edited', async () => {
    as(coach)
    const { body } = await submit({ entityType: 'PROGRAM', title: `Draft ${run}`, description: 'First version of it.' })
    const id = body.promotion.id

    as(admin)
    await decide(json('http://localhost/x', 'POST', { decision: 'CHANGES_REQUESTED', note: 'Add a schedule please.' }), params(id))

    const stranger = await makeUser('MEMBER')
    as(stranger)
    let res = await editListing(json('http://localhost/x', 'PATCH', { entityType: 'PROGRAM', title: 'Hijack', description: 'Not mine at all.' }), params(id))
    expect(res.status).toBe(404)

    as(coach)
    res = await editListing(
      json('http://localhost/x', 'PATCH', {
        entityType: 'PROGRAM',
        title: `Draft ${run} v2`,
        description: 'Second version, with a schedule.',
        scheduleText: 'Thursdays',
      }),
      params(id)
    )
    expect(res.status).toBe(200)
    const after = await prisma.promotionRequest.findUniqueOrThrow({ where: { id } })
    expect(after).toMatchObject({ status: 'PENDING', adminNote: null })
    const listing = await prisma.programListing.findUniqueOrThrow({ where: { id: after.entityId } })
    expect(listing).toMatchObject({ title: `Draft ${run} v2`, scheduleText: 'Thursdays' })

    // A listing cannot change type on edit.
    res = await editListing(
      json('http://localhost/x', 'PATCH', { entityType: 'EVENT', title: 'x', description: 'y'.repeat(20), startDate: future(1), endDate: future(1, 1) }),
      params(id)
    )
    expect(res.status).toBe(400)

    as(admin)
    expect((await approve(id)).body.promotion.status).toBe('LIVE')
    // Re-deciding is refused rather than taking the live listing down.
    const again = await decide(json('http://localhost/x', 'POST', { decision: 'REJECT', note: 'Changed my mind.' }), params(id))
    expect(again.status).toBe(409)
    expect((await prisma.programListing.findUniqueOrThrow({ where: { id: after.entityId } })).status).toBe('PUBLISHED')

    as(coach)
    res = await editListing(json('http://localhost/x', 'PATCH', { entityType: 'PROGRAM', title: 'Late edit', description: 'After going live.' }), params(id))
    expect(res.status).toBe(409)
  })

  it('lists only the caller\'s own listings, with the listing data attached', async () => {
    as(coach)
    const res = await listMine(json('http://localhost/api/promotions?mine=1&type=PROGRAM', 'GET'))
    const { listings } = await res.json()
    expect(listings.length).toBeGreaterThan(0)
    for (const l of listings) {
      expect(l.entityType).toBe('PROGRAM')
      expect(l.entity?.title).toEqual(expect.any(String))
    }
    const ids = listings.map((l: any) => l.id)
    const owners = await prisma.promotionRequest.findMany({ where: { id: { in: ids } }, select: { userId: true } })
    expect(new Set(owners.map((o) => o.userId))).toEqual(new Set([coach.id]))
  })

  it('validates submissions', async () => {
    as(coach)
    expect((await submit({ entityType: 'PROGRAM', title: 'Paid', description: 'No price given here.', isFree: false })).status).toBe(400)
    expect(
      (await submit({ entityType: 'EVENT', title: 'Backwards', description: 'Ends before it starts.', startDate: future(5, 2), endDate: future(5) })).status
    ).toBe(400)
    currentSession = null
    expect((await submit({ entityType: 'PROGRAM', title: 'Anon', description: 'Signed out.' })).status).toBe(401)
  })
})

describe('admin listing fees', () => {
  it('is admin-only and refuses an active zero fee', async () => {
    const member = await makeUser('MEMBER')
    as(member)
    expect((await getFees()).status).toBe(403)
    expect((await putFee(json('http://localhost/x', 'PUT', { entityType: 'EVENT', priceCents: 100, isActive: true }))).status).toBe(403)

    as(admin)
    expect((await putFee(json('http://localhost/x', 'PUT', { entityType: 'EVENT', priceCents: 0, isActive: true }))).status).toBe(400)
    expect((await putFee(json('http://localhost/x', 'PUT', { entityType: 'EVENT', priceCents: -5, isActive: false }))).status).toBe(400)
    expect((await putFee(json('http://localhost/x', 'PUT', { entityType: 'EVENT', priceCents: 1500, isActive: false }))).status).toBe(200)
    const { fees } = await (await getFees()).json()
    expect(fees.find((f: any) => f.entityType === 'EVENT')).toMatchObject({ priceCents: 1500, isActive: false, updatedByUserId: admin.id })
  })
})
