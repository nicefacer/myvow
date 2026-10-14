/**
 * @jest-environment node
 */

/**
 * My Bookings section 6 (spec 6.2) against a real database, the model faked.
 * Pins: withheld below the event floor (the agent is never called); the agent
 * sees only this coach's own aggregates; the daily quota; and that every run,
 * succeeded or failed, is recorded. Run `npm run test:db:reset` first.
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
process.env.STOREFRONT_SUGGESTION_EVENT_FLOOR = '10'
process.env.STOREFRONT_SUGGESTIONS_DAILY = '2'

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const sugg = require('@/lib/coach-storefront/suggestions') as typeof import('@/lib/coach-storefront/suggestions')
const { recordEvents } = require('@/lib/coach-storefront/events') as typeof import('@/lib/coach-storefront/events')
/* eslint-enable @typescript-eslint/no-require-imports */
const { generateSuggestions, suggestionsView, buildAggregates } = sugg

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
const ADVICE = [{ area: 'storefront' as const, title: 'Add a profile photo', detail: 'Your page has no photo (hasPhoto is false).' }]

async function makeCoach() {
  n += 1
  const user = await prisma.user.create({
    data: { email: `csug-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `csug-${n}-${run}`, displayName: 'C', title: 'T', about: 'a', isPublished: true },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}
const views = (profileId: string, k: number) =>
  recordEvents(Array.from({ length: k }, () => ({ profileId, kind: 'PROFILE_VIEW' as const })))
const jobs = (userId: string) => prisma.coachCourseAiJob.findMany({ where: { requestedByUserId: userId, kind: 'STOREFRONT_SUGGESTIONS' } })

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

it('REGRESSION: below the event floor it is withheld and the agent is never called', async () => {
  const c = await makeCoach()
  await views(c.profileId, 9)
  const agent = jest.fn()
  await expect(generateSuggestions(c.userId, agent)).rejects.toMatchObject({ status: 409 })
  expect(agent).not.toHaveBeenCalled()
  expect(await jobs(c.userId)).toHaveLength(0)
  expect(await suggestionsView(c.profileId, c.userId)).toEqual({ state: 'withheld', events: 9, floor: 10 })
})

it('above the floor: runs, stores the result, and section 6 shows it', async () => {
  const c = await makeCoach()
  await views(c.profileId, 10)
  expect(await suggestionsView(c.profileId, c.userId)).toEqual({ state: 'none', events: 10 })
  const agent = jest.fn(async () => ADVICE)
  expect(await generateSuggestions(c.userId, agent)).toEqual(ADVICE)
  const view = await suggestionsView(c.profileId, c.userId)
  expect(view.state).toBe('ready')
  expect(view.state === 'ready' && view.suggestions).toEqual(ADVICE)
  const [job] = await jobs(c.userId)
  expect(job).toMatchObject({ status: 'SUCCEEDED', courseId: null })
})

it('REGRESSION: the agent sees only this coach -- no other coach id or numbers', async () => {
  const me = await makeCoach()
  const other = await makeCoach()
  await views(me.profileId, 12)
  await recordEvents(Array.from({ length: 40 }, () => ({ profileId: other.profileId, kind: 'SEARCH_CLICK' as const, position: 1 })))
  await recordEvents(Array.from({ length: 3 }, () => ({ profileId: me.profileId, kind: 'SEARCH_CLICK' as const, position: 2 })))
  const agent = jest.fn(async (_aggregates: Record<string, unknown>) => ADVICE)
  await generateSuggestions(me.userId, agent)
  const shown = JSON.stringify(agent.mock.calls[0][0])
  expect(shown).not.toContain(other.profileId)
  expect(shown).not.toContain(other.userId)
  expect(shown).not.toContain(me.profileId) // ids are not needed to give advice
  expect(shown).not.toMatch(/"40"|:40[,}]/)
  // Her rank is her own place and the field size, nothing about who is above her.
  const aggregates = await buildAggregates(me.profileId)
  expect(aggregates.directory.opens).toBe(3)
  expect(Object.keys(aggregates.directory.rankOverall ?? {}).sort()).toEqual(['of', 'position'])
})

it('enforces the daily quota and records a failed run against it', async () => {
  const c = await makeCoach()
  await views(c.profileId, 10)
  await expect(generateSuggestions(c.userId, jest.fn(async () => { throw new Error('model down') }))).rejects.toThrow('model down')
  await generateSuggestions(c.userId, jest.fn(async () => ADVICE))
  await expect(generateSuggestions(c.userId, jest.fn(async () => ADVICE))).rejects.toMatchObject({ status: 429 })
  expect((await jobs(c.userId)).map((j) => j.status).sort()).toEqual(['FAILED', 'SUCCEEDED'])
})

it('a user without a storefront is refused', async () => {
  n += 1
  const u = await prisma.user.create({
    data: { email: `csug-x-${n}-${run}@example.test`, firstName: 'U', lastName: 'X', role: 'MEMBER' },
    select: { id: true },
  })
  await expect(generateSuggestions(u.id, jest.fn())).rejects.toMatchObject({ status: 403 })
})
