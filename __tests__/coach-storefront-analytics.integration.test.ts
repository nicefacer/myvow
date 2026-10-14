/**
 * @jest-environment node
 */

/**
 * Storefront event capture and the My Bookings analytics, against a real
 * database. Pins the honest-zero rule (no rows -> 0 everywhere, null ranks,
 * no crash), the bucketing, the rank that reveals only the coach's own place,
 * and the click beacon that accepts nothing but a tagged SECTION_CLICK.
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const events = require('@/lib/coach-storefront/events') as typeof import('@/lib/coach-storefront/events')
const analytics = require('@/lib/coach-storefront/analytics') as typeof import('@/lib/coach-storefront/analytics')
const beacon = require('@/app/api/coach/storefront-events/route') as typeof import('@/app/api/coach/storefront-events/route')
/* eslint-enable @typescript-eslint/no-require-imports */
const { recordEvents, recordForHandle, parsePosition } = events
const { searchAnalytics, performanceAnalytics, checkoutAnalytics, errorAnalytics, bucketStarts, rankOf } = analytics

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
// A unique specialty per run, so other suites' coaches never join the category.
const SPECIALTY = `spec-${run}`

async function makeProfile(opts: { published?: boolean; specialty?: string } = {}) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `csa-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'COACH' },
    select: { id: true },
  })
  return prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `csa-${n}-${run}`,
      displayName: 'C',
      title: 'T',
      about: 'a',
      isPublished: opts.published ?? true,
      specialties: opts.specialty ? [opts.specialty] : [],
    },
    select: { id: true, handle: true },
  })
}

function beaconReq(body: unknown, ip = `10.0.${n}.1`) {
  return new Request('http://localhost/api/coach/storefront-events', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  })
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('pure helpers', () => {
  it('bucketStarts gives a day of hours, a month of days, a year of months, five years', () => {
    const now = new Date('2026-10-13T15:42:00Z')
    expect(bucketStarts(now, 'hour')).toHaveLength(24)
    expect(bucketStarts(now, 'hour').at(-1)).toEqual(new Date('2026-10-13T15:00:00Z'))
    expect(bucketStarts(now, 'day')[0]).toEqual(new Date('2026-09-14T00:00:00Z'))
    expect(bucketStarts(now, 'month')[0]).toEqual(new Date('2025-11-01T00:00:00Z'))
    expect(bucketStarts(now, 'year')).toEqual([2022, 2023, 2024, 2025, 2026].map((y) => new Date(Date.UTC(y, 0, 1))))
  })

  it('rankOf is null with no clicks, and counts only coaches who have some', () => {
    expect(rankOf(0, [5, 3])).toBeNull()
    expect(rankOf(4, [5, 3, 0, 0])).toEqual({ position: 2, of: 3 })
    expect(rankOf(9, [])).toEqual({ position: 1, of: 1 })
  })

  it('parsePosition accepts a positive integer and nothing else', () => {
    expect(parsePosition('3')).toBe(3)
    expect(parsePosition(['7', '8'])).toBe(7)
    for (const bad of [undefined, '', '0', '-1', '2.5', 'abc', '999999']) expect(parsePosition(bad)).toBeNull()
  })
})

describe('honest zeros', () => {
  it('REGRESSION: a coach with no rows reads 0 everywhere and is unranked, without crashing', async () => {
    const p = await makeProfile({ specialty: SPECIALTY })
    const search = await searchAnalytics(p.id, 'day')
    expect(search.buckets).toHaveLength(30)
    expect(search.buckets.every((b) => b.impressions === 0 && b.clicks === 0 && b.avgPosition === null)).toBe(true)
    expect(search.totals).toEqual({ impressions: 0, clicks: 0, avgPosition: null })

    const perf = await performanceAnalytics(p.id)
    expect(perf.orders).toEqual({ total: 0, inProgress: 0, completed: 0, refunded: 0 })
    expect(perf.searchClicks).toBe(0)
    expect(perf.overallRank).toBeNull()
    expect(perf.categoryRank).toBeNull()
    expect(perf.clicked).toEqual([])
    expect(perf.pages).toEqual([])

    expect(await checkoutAnalytics(p.id)).toMatchObject({ started: 0, succeeded: 0, failed: 0, abandoned: 0, stoppedAt: [] })
    expect((await errorAnalytics(p.id)).missing).toEqual([])
  })
})

describe('with events', () => {
  it('buckets impressions and clicks, with the average position weighted by impressions', async () => {
    const p = await makeProfile()
    const now = new Date()
    await recordEvents([
      { profileId: p.id, kind: 'SEARCH_IMPRESSION', position: 1 },
      { profileId: p.id, kind: 'SEARCH_IMPRESSION', position: 3 },
      { profileId: p.id, kind: 'SEARCH_IMPRESSION', position: 5 },
      { profileId: p.id, kind: 'SEARCH_CLICK', position: 3 },
    ])
    const search = await searchAnalytics(p.id, 'hour', now)
    const current = search.buckets.at(-1)!
    expect(current).toMatchObject({ impressions: 3, clicks: 1, avgPosition: 3 })
    expect(search.totals).toEqual({ impressions: 3, clicks: 1, avgPosition: 3 })
    // The year view sees the same rows in its current bucket.
    expect((await searchAnalytics(p.id, 'year', now)).buckets.at(-1)).toMatchObject({ impressions: 3, clicks: 1 })
  })

  it('ranks a coach by directory clicks overall and in her category, revealing only her place', async () => {
    const leader = await makeProfile({ specialty: SPECIALTY })
    const me = await makeProfile({ specialty: SPECIALTY })
    const click = (profileId: string, k: number) =>
      recordEvents(Array.from({ length: k }, () => ({ profileId, kind: 'SEARCH_CLICK' as const, position: 1 })))
    await click(leader.id, 5)
    await click(me.id, 2)
    const perf = await performanceAnalytics(me.id)
    expect(perf.searchClicks).toBe(2)
    expect(perf.category).toBe(SPECIALTY)
    expect(perf.categoryRank).toEqual({ position: 2, of: 2 })
    expect(perf.overallRank?.position).toBeGreaterThanOrEqual(2)
    expect(JSON.stringify(perf)).not.toContain(leader.id)
  })

  it('lists what was clicked and which pages were visited, most first', async () => {
    const p = await makeProfile()
    await recordEvents([
      { profileId: p.id, kind: 'SECTION_CLICK', targetKey: 'cta:book-now' },
      { profileId: p.id, kind: 'SECTION_CLICK', targetKey: 'cta:book-now' },
      { profileId: p.id, kind: 'SECTION_CLICK', targetKey: 'cta:message-coach' },
      { profileId: p.id, kind: 'PROFILE_VIEW' },
      { profileId: p.id, kind: 'PRODUCT_VIEW', targetKey: 'product:intensive' },
      { profileId: p.id, kind: 'PRODUCT_VIEW', targetKey: 'product:intensive' },
    ])
    const perf = await performanceAnalytics(p.id)
    expect(perf.clicked).toEqual([
      { target: 'cta:book-now', count: 2 },
      { target: 'cta:message-coach', count: 1 },
    ])
    expect(perf.pages).toEqual([
      { target: 'product:intensive', count: 2 },
      { target: 'storefront', count: 1 },
    ])
  })

  it('reports checkout outcomes and where buyers stopped', async () => {
    const p = await makeProfile()
    await recordEvents([
      { profileId: p.id, kind: 'CHECKOUT_STARTED', targetKey: 'product:a' },
      { profileId: p.id, kind: 'CHECKOUT_STARTED', targetKey: 'product:a' },
      { profileId: p.id, kind: 'CHECKOUT_SUCCEEDED', targetKey: 'product:a' },
      { profileId: p.id, kind: 'CHECKOUT_ABANDONED', targetKey: 'product:a' },
      { profileId: p.id, kind: 'CHECKOUT_FAILED', targetKey: 'stage:contact-details' },
      { profileId: p.id, kind: 'CHECKOUT_FAILED', targetKey: 'stage:contact-details' },
    ])
    expect(await checkoutAnalytics(p.id)).toMatchObject({
      started: 2,
      succeeded: 1,
      abandoned: 1,
      failed: 2,
      stoppedAt: [
        { stage: 'contact-details', count: 2 },
        { stage: 'payment-page', count: 1 },
      ],
    })
  })

  it('lists missing pages with counts', async () => {
    const p = await makeProfile()
    await recordForHandle(p.handle, { kind: 'NOT_FOUND', targetKey: 'product:old-link' })
    await recordForHandle(p.handle, { kind: 'NOT_FOUND', targetKey: 'product:old-link' })
    const { missing } = await errorAnalytics(p.id)
    expect(missing).toHaveLength(1)
    expect(missing[0]).toMatchObject({ target: 'product:old-link', count: 2 })
    expect(missing[0].lastSeen).toBeInstanceOf(Date)
  })

  it('REGRESSION: an unknown or unpublished handle is recorded nowhere', async () => {
    const draft = await makeProfile({ published: false })
    const before = await prisma.coachStorefrontEvent.count()
    await recordForHandle(`no-such-${run}`, { kind: 'NOT_FOUND', targetKey: 'product:x' })
    await recordForHandle(draft.handle, { kind: 'PROFILE_VIEW' })
    expect(await prisma.coachStorefrontEvent.count()).toBe(before)
  })
})

describe('the click beacon', () => {
  it('records a tagged click as SECTION_CLICK and nothing about the visitor', async () => {
    const p = await makeProfile()
    const res = await beacon.POST(beaconReq({ handle: p.handle, target: 'cta:book-now' }))
    expect(res.status).toBe(204)
    const rows = await prisma.coachStorefrontEvent.findMany({ where: { profileId: p.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'SECTION_CLICK', targetKey: 'cta:book-now', position: null })
    // The row has no column that could hold who clicked.
    expect(Object.keys(rows[0]).sort()).toEqual(['createdAt', 'id', 'kind', 'position', 'profileId', 'targetKey'])
  })

  it('REGRESSION: refuses free text, other kinds, and junk -- silently, with 204', async () => {
    const p = await makeProfile()
    for (const body of [
      { handle: p.handle, target: 'Hello <script>' },
      { handle: p.handle, target: 'cta:book-now', kind: 'CHECKOUT_SUCCEEDED' },
      { handle: 'Not A Handle', target: 'cta:x' },
      'nonsense',
    ]) {
      expect((await beacon.POST(beaconReq(body))).status).toBe(204)
    }
    const rows = await prisma.coachStorefrontEvent.findMany({ where: { profileId: p.id } })
    // Only the one with an extra key got through, and it was recorded as a click.
    expect(rows.map((r) => r.kind)).toEqual(['SECTION_CLICK'])
  })

  it('rate-limits one address', async () => {
    const p = await makeProfile()
    for (let i = 0; i < 70; i += 1) await beacon.POST(beaconReq({ handle: p.handle, target: 'cta:spam' }, '10.9.9.9'))
    expect(await prisma.coachStorefrontEvent.count({ where: { profileId: p.id } })).toBe(60)
  })
})
