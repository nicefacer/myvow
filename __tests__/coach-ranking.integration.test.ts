/**
 * @jest-environment node
 */

/**
 * Slice 24 against a real database: the directory orders published coaches by
 * the ranking score, paid boosts still lead their placement, and a coach sees
 * her own position. Run `npm run test:db:reset` first.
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
const { getCoaches } = require('@/lib/coach-directory') as typeof import('@/lib/coach-directory')
const { coachOwnRanking, rankingSignals } = require('@/lib/coach-ranking-signals') as typeof import('@/lib/coach-ranking-signals')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeCoach(over: { ratingAverage?: number; ratingCount?: number; isPublished?: boolean; boostedUntil?: Date | null } = {}) {
  n += 1
  const user = await prisma.user.create({
    data: { email: `rank-${n}-${run}@example.test`, firstName: 'R', lastName: `N${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `rank-${n}-${run}`,
      displayName: `Rank ${n}`,
      title: 'T',
      about: 'a',
      isPublished: over.isPublished ?? true,
      ratingAverage: over.ratingAverage ?? 0,
      ratingCount: over.ratingCount ?? 0,
      boostedUntil: over.boostedUntil ?? null,
      boostPlacement: over.boostedUntil ? 'DIRECTORY_TOP' : null,
    },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}
const position = (coaches: { id: string }[], id: string) => coaches.findIndex((c) => c.id === id)

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('the directory order', () => {
  it('REGRESSION: an active coach outranks an otherwise identical absent one (presence now counts)', async () => {
    const active = await makeCoach({ ratingAverage: 4.5, ratingCount: 10 })
    const absent = await makeCoach({ ratingAverage: 4.5, ratingCount: 10 })
    await prisma.userPresence.create({ data: { userId: active.userId, lastSeenAt: new Date() } })
    const { coaches } = await getCoaches()
    expect(position(coaches, active.profileId)).toBeLessThan(position(coaches, absent.profileId))
    expect(coaches.find((c) => c.id === active.profileId)?.rank).toBeGreaterThan(0)
  })

  it('a live DIRECTORY_TOP boost still leads, whatever the score', async () => {
    const strong = await makeCoach({ ratingAverage: 5, ratingCount: 200 })
    await prisma.userPresence.create({ data: { userId: strong.userId, lastSeenAt: new Date() } })
    const boosted = await makeCoach({ boostedUntil: new Date(Date.now() + 86_400_000) })
    const { coaches } = await getCoaches()
    expect(position(coaches, boosted.profileId)).toBeLessThan(position(coaches, strong.profileId))
  })

  it('search impressions and clicks are counted per coach, never across coaches', async () => {
    const a = await makeCoach()
    const b = await makeCoach()
    await prisma.coachStorefrontEvent.createMany({
      data: [
        ...Array.from({ length: 3 }, () => ({ profileId: a.profileId, kind: 'SEARCH_IMPRESSION' as const, position: 1 })),
        { profileId: a.profileId, kind: 'SEARCH_CLICK' as const, position: 1 },
      ],
    })
    const signals = await rankingSignals([
      { id: a.profileId, userId: a.userId, counselorId: null, ratingAverage: 0, ratingCount: 0, acceptingClients: true },
      { id: b.profileId, userId: b.userId, counselorId: null, ratingAverage: 0, ratingCount: 0, acceptingClients: true },
    ])
    expect(signals.get(a.profileId)).toMatchObject({ impressions: 3, clicks: 1 })
    expect(signals.get(b.profileId)).toMatchObject({ impressions: 0, clicks: 0 })
  })
})

describe('coachOwnRanking', () => {
  it('gives a published coach her score, parts and position; an unpublished one is not ranked', async () => {
    const me = await makeCoach({ ratingAverage: 4.9, ratingCount: 30 })
    const mine = await coachOwnRanking(me.profileId)
    expect(mine).not.toBeNull()
    expect(mine!.position).toBeGreaterThanOrEqual(1)
    expect(mine!.position).toBeLessThanOrEqual(mine!.of)
    expect(Object.keys(mine!.parts).sort()).toEqual(['activity', 'completed', 'engagement', 'rating', 'refunds', 'response'])

    const hidden = await makeCoach({ isPublished: false })
    expect(await coachOwnRanking(hidden.profileId)).toBeNull()
  })
})
