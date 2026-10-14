/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
let seq = 0

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

async function makeUser(label: string) {
  seq += 1
  return prisma.user.create({
    data: {
      email: `testimonial-live-${label}-${RUN}-${seq}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Person',
      role: 'MEMBER',
    },
    select: { id: true },
  })
}

describe('TestimonialLiveSession / TestimonialSessionInvite schema', () => {
  it('creates a session defaulting to SCHEDULED and an invite for another user', async () => {
    const host = await makeUser('host')
    const guest = await makeUser('guest')
    const session = await prisma.testimonialLiveSession.create({
      data: { hostUserId: host.id, title: 'Our story', scheduledAt: new Date(Date.now() + 3600_000) },
    })
    expect(session.status).toBe('SCHEDULED')
    expect(session.coachProfileId).toBeNull()
    expect(session.startedAt).toBeNull()
    expect(session.endedAt).toBeNull()

    const invite = await prisma.testimonialSessionInvite.create({
      data: { sessionId: session.id, userId: guest.id },
    })
    expect(invite.sessionId).toBe(session.id)
    expect(invite.userId).toBe(guest.id)
  })

  it('rejects a duplicate invite for the same (session, user)', async () => {
    const host = await makeUser('host2')
    const guest = await makeUser('guest2')
    const session = await prisma.testimonialLiveSession.create({ data: { hostUserId: host.id } })
    await prisma.testimonialSessionInvite.create({ data: { sessionId: session.id, userId: guest.id } })
    await expect(
      prisma.testimonialSessionInvite.create({ data: { sessionId: session.id, userId: guest.id } }),
    ).rejects.toThrow()
  })

  it('persists an ENDED session with timestamps', async () => {
    const host = await makeUser('host3')
    const startedAt = new Date(Date.now() - 1800_000)
    const endedAt = new Date()
    const session = await prisma.testimonialLiveSession.create({
      data: { hostUserId: host.id, status: 'ENDED', startedAt, endedAt },
    })
    const found = await prisma.testimonialLiveSession.findUniqueOrThrow({ where: { id: session.id } })
    expect(found.status).toBe('ENDED')
    expect(found.endedAt?.getTime()).toBe(endedAt.getTime())
  })
})
