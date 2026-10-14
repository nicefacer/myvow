/**
 * @jest-environment node
 */

/**
 * The heartbeat route: it records the CALLER only and is rate limited.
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

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const route = require('@/app/api/presence/heartbeat/route') as typeof import('@/app/api/presence/heartbeat/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
async function makeUser(): Promise<string> {
  n += 1
  const u = await prisma.user.create({
    data: { email: `hb-${n}-${run}@example.test`, firstName: 'H', lastName: `U${n}`, role: 'MEMBER' },
    select: { id: true },
  })
  return u.id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('POST /api/presence/heartbeat', () => {
  it('401 for a signed-out caller', async () => {
    getServerSession.mockResolvedValue(null)
    expect((await route.POST()).status).toBe(401)
  })

  it('REGRESSION: is rate limited per user, so one account cannot hammer a single presence row', async () => {
    const userId = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: userId } })
    const statuses: number[] = []
    for (let i = 0; i < 12; i += 1) statuses.push((await route.POST()).status)
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(200))
    expect(statuses.slice(10)).toEqual([429, 429])
  })

  it('does not let one account exhaust another accounts allowance', async () => {
    const a = await makeUser()
    const b = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: a } })
    for (let i = 0; i < 12; i += 1) await route.POST()
    getServerSession.mockResolvedValue({ user: { id: b } })
    expect((await route.POST()).status).toBe(200)
  })
})
