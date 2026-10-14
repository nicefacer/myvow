/**
 * @jest-environment node
 */

/**
 * A coach boosting her own storefront (spec 6.4, My Bookings section 7),
 * against a real database: off until she opts in, refused for an unpublished
 * storefront, one request in progress at a time, and the request rides the
 * ordinary promotion spine to a live, self-expiring boost.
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
// The moderation agent degrades to { flagged: false } without a key.
delete process.env.TOGETHER_API_KEY

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const boost = require('@/lib/coach-storefront/boost') as typeof import('@/lib/coach-storefront/boost')
const { handleCheckoutCompleted } = require('@/lib/stripe-checkout') as typeof import('@/lib/stripe-checkout')
/* eslint-enable @typescript-eslint/no-require-imports */
const { setBoostOptIn, requestCoachBoost, coachBoostState } = boost

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeCoach(isPublished = true) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `cboost-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `cboost-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a', isPublished },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

it('REGRESSION: boosting is off until the coach opts in', async () => {
  const c = await makeCoach()
  expect((await coachBoostState(c.profileId)).optIn).toBe(false)
  await expect(requestCoachBoost(c.userId, '')).rejects.toMatchObject({ status: 409 })
  expect(await prisma.promotionRequest.count({ where: { entityId: c.profileId } })).toBe(0)
})

it('refuses an unpublished storefront', async () => {
  const c = await makeCoach(false)
  await setBoostOptIn(c.userId, true)
  await expect(requestCoachBoost(c.userId, '')).rejects.toMatchObject({ status: 409 })
})

it('allows one request in progress at a time', async () => {
  const c = await makeCoach()
  await setBoostOptIn(c.userId, true)
  const first = await requestCoachBoost(c.userId, 'Launching couples sessions this month.')
  await expect(requestCoachBoost(c.userId, 'again')).rejects.toMatchObject({ status: 409 })
  const row = await prisma.promotionRequest.findUniqueOrThrow({ where: { id: first.id } })
  expect(row).toMatchObject({ entityType: 'COACH_PROFILE', entityId: c.profileId, status: 'PENDING', userId: c.userId })
  expect((await coachBoostState(c.profileId)).request).toMatchObject({ id: first.id, status: 'PENDING' })
})

it('approved and paid: the storefront is boosted until a date, then the boost lapses on its own', async () => {
  const c = await makeCoach()
  await setBoostOptIn(c.userId, true)
  const { id } = await requestCoachBoost(c.userId, '')
  await prisma.promotionRequest.update({ where: { id }, data: { status: 'APPROVED' } })
  await handleCheckoutCompleted('promotion_fee', {
    amount_total: 5_000,
    metadata: { type: 'promotion_fee', promotionRequestId: id, placement: 'CATEGORY_TOP', amountCents: '5000', boostDays: '14' },
  } as never)
  const state = await coachBoostState(c.profileId)
  expect(state.request?.status).toBe('LIVE')
  expect(state.live?.placement).toBe('CATEGORY_TOP')
  // Fifteen days on, with no job having run, it is no longer live.
  expect((await coachBoostState(c.profileId, new Date(Date.now() + 15 * 86_400_000))).live).toBeNull()
})

it('a user without a storefront is refused', async () => {
  n += 1
  const u = await prisma.user.create({
    data: { email: `cboost-x-${n}-${run}@example.test`, firstName: 'U', lastName: 'X', role: 'MEMBER' },
    select: { id: true },
  })
  await expect(setBoostOptIn(u.id, true)).rejects.toMatchObject({ status: 403 })
})
