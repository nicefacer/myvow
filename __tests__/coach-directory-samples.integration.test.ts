/**
 * @jest-environment node
 */

/**
 * The marketplace must stop presenting invented coaches as real listings once
 * real ones exist, and must not present them at all in production.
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
const dir = require('@/lib/coach-directory') as typeof import('@/lib/coach-directory')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

// One test below unpublishes EVERY coach profile with no `where`. Prove we are
// on the throwaway database before any test can run.
beforeAll(async () => {
  const rows = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`refusing to run: connected to ${rows[0].current_database}, expected ${TEST_DB}`)
  }
})

afterAll(async () => {
  await prisma.$disconnect()
})

/** Run `fn` with NODE_ENV=production, restoring it even if `fn` throws. */
async function inProduction<T>(fn: () => Promise<T>): Promise<T> {
  const prev = process.env.NODE_ENV
  // @ts-expect-error -- NODE_ENV is readonly in the types, writable at runtime
  process.env.NODE_ENV = 'production'
  try {
    return await fn()
  } finally {
    // @ts-expect-error -- restore
    process.env.NODE_ENV = prev
  }
}

describe('getCoaches', () => {
  it('returns real published coaches and reports that samples are not in use', async () => {
    const user = await prisma.user.create({
      data: { email: `dirs-${run}@example.test`, firstName: 'Real', lastName: 'Coach', role: 'COACH' },
      select: { id: true },
    })
    await prisma.coachProfile.create({
      data: {
        userId: user.id,
        handle: `dirs-${run}`,
        displayName: 'Real Coach',
        title: 'LMFT',
        about: 'Real',
        isPublished: true,
      },
    })

    const result = await dir.getCoaches()
    expect(result.usingSamples).toBe(false)
    expect(result.coaches.some((c) => c.handle === `dirs-${run}`)).toBe(true)
    // A real listing must never be shown alongside invented ones.
    expect(result.coaches.some((c) => c.id.startsWith('sample-'))).toBe(false)
  })

  it('REGRESSION: in production, no published coaches yields an empty list, not samples', async () => {
    await inProduction(async () => {
      await prisma.coachProfile.updateMany({ data: { isPublished: false } })
      const result = await dir.getCoaches()
      expect(result.usingSamples).toBe(false)
      expect(result.coaches).toEqual([])
    })
  })

  it('outside production, an empty directory still falls back to samples', async () => {
    await prisma.coachProfile.updateMany({ data: { isPublished: false } })
    const result = await dir.getCoaches()
    expect(result.usingSamples).toBe(true)
    expect(result.coaches.length).toBeGreaterThan(0)
  })
})

describe('getCoachByHandle', () => {
  it('REGRESSION: in production, a sample handle is not found', async () => {
    await inProduction(async () => {
      // dr-sarah-jenkins is SAMPLE_COACHES[0]; it must not resolve as a real
      // coach, or a visitor can book a person who does not exist.
      expect(await dir.getCoachByHandle('dr-sarah-jenkins')).toBeUndefined()
    })
  })

  it('outside production, a sample handle still resolves', async () => {
    expect((await dir.getCoachByHandle('dr-sarah-jenkins'))?.id).toBe('sample-1')
  })
})

describe('toListing', () => {
  it('REGRESSION: an unlisted service never reaches the public storefront', async () => {
    // isListed is the one privacy guarantee in toListing: a bespoke price
    // agreed with one client in chat must not appear on the public page.
    const user = await prisma.user.create({
      data: {
        email: `dirlist-${run}@example.test`,
        firstName: 'List',
        lastName: 'Coach',
        role: 'COACH',
      },
      select: { id: true },
    })
    const profile = await prisma.coachProfile.create({
      data: {
        userId: user.id,
        handle: `dirlist-${run}`,
        displayName: 'List Coach',
        title: 'LMFT',
        about: 'Real',
        isPublished: true,
      },
      select: { id: true },
    })
    await prisma.coachService.createMany({
      data: [
        {
          profileId: profile.id,
          title: 'Initial consultation',
          priceCents: 12000,
          currency: 'USD',
          sortOrder: 0,
        },
        {
          profileId: profile.id,
          title: 'Bespoke retainer for one client',
          priceCents: 90000,
          currency: 'USD',
          isListed: false,
          sortOrder: 1,
        },
      ],
    })

    const listing = await dir.getCoachByHandle(`dirlist-${run}`)
    expect(listing?.services.map((s) => s.title)).toEqual(['Initial consultation'])
  })
})

describe('getCoachHandles', () => {
  it('REGRESSION: in production, no sample handle is pre-rendered', async () => {
    await inProduction(async () => {
      await prisma.coachProfile.updateMany({ data: { isPublished: false } })
      expect(await dir.getCoachHandles()).toEqual([])
    })
  })

  it('outside production, an empty directory still pre-renders the sample handles', async () => {
    await prisma.coachProfile.updateMany({ data: { isPublished: false } })
    expect(await dir.getCoachHandles()).toContain('dr-sarah-jenkins')
  })
})
