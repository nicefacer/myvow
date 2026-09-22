/**
 * @jest-environment node
 *
 * Church member-seat enforcement, against the real test database.
 *
 * Church.maxMemberLicenses used to be decorative -- a church could enrol past
 * it. These pin the enforcement: a seat is an ACTIVE membership, an invitation
 * is refused when active + invited would exceed the cap, and acceptance is
 * refused (atomically) when no seat is free. The last case is the one a mocked
 * prisma could not prove, because the guard is a count-then-write inside a
 * transaction.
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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const {
  seatUsage,
  checkInviteSeat,
  acceptWithinSeatLimit,
} = require('@/lib/church/seats')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = Date.now()
const churchIds: string[] = []
const userIds: string[] = []

async function makeChurch(limit: number): Promise<string> {
  const church = await prisma.church.create({
    data: {
      name: `Seat Test ${RUN}-${churchIds.length}`,
      slug: `seat-test-${RUN}-${churchIds.length}`,
      maxMemberLicenses: limit,
    },
    select: { id: true },
  })
  churchIds.push(church.id)
  return church.id
}

async function makeUser(label: string): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `seat-${label}-${RUN}-${userIds.length}@test.invalid`, firstName: 'Seat', lastName: label },
    select: { id: true },
  })
  userIds.push(user.id)
  return user.id
}

async function member(churchId: string, userId: string, status: 'INVITED' | 'ACTIVE', token?: string) {
  await prisma.churchMembership.create({
    data: { churchId, userId, status, inviteToken: token ?? null, acceptedAt: status === 'ACTIVE' ? new Date() : null },
  })
}

afterAll(async () => {
  await prisma.churchMembership.deleteMany({ where: { churchId: { in: churchIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.church.deleteMany({ where: { id: { in: churchIds } } })
  await prisma.$disconnect()
})

describe('seatUsage', () => {
  it('counts active seats and reserved invitations against the limit', async () => {
    const churchId = await makeChurch(3)
    await member(churchId, await makeUser('a'), 'ACTIVE')
    await member(churchId, await makeUser('b'), 'ACTIVE')
    await member(churchId, await makeUser('c'), 'INVITED')

    const usage = await seatUsage(churchId)
    expect(usage).toMatchObject({ limit: 3, active: 2, invited: 1, remaining: 1, canInvite: false })
  })
})

describe('checkInviteSeat', () => {
  it('allows a new invite while active + invited is under the limit', async () => {
    const churchId = await makeChurch(2)
    await member(churchId, await makeUser('d'), 'ACTIVE')
    const fresh = await makeUser('e')
    expect(await checkInviteSeat(churchId, fresh)).toEqual({ ok: true })
  })

  it('refuses a new invite once active + invited reaches the limit', async () => {
    const churchId = await makeChurch(1)
    await member(churchId, await makeUser('f'), 'INVITED')
    const fresh = await makeUser('g')
    const result = await checkInviteSeat(churchId, fresh)
    expect(result.ok).toBe(false)
    expect(result.usage).toMatchObject({ limit: 1, invited: 1 })
  })

  it('allows re-inviting someone who already holds a slot, without a free seat', async () => {
    const churchId = await makeChurch(1)
    const existing = await makeUser('h')
    await member(churchId, existing, 'INVITED')
    // The church is full (1 of 1 reserved), but re-inviting the same person
    // does not need another seat.
    expect(await checkInviteSeat(churchId, existing)).toEqual({ ok: true })
  })
})

describe('acceptWithinSeatLimit', () => {
  it('accepts when a seat is free and turns the row ACTIVE', async () => {
    const churchId = await makeChurch(1)
    const userId = await makeUser('i')
    await member(churchId, userId, 'INVITED', `tok-i-${RUN}`)

    const result = await acceptWithinSeatLimit(`tok-i-${RUN}`, userId)
    expect(result).toEqual({ ok: true, churchId })
    const row = await prisma.churchMembership.findFirst({ where: { churchId, userId } })
    expect(row.status).toBe('ACTIVE')
    expect(row.inviteToken).toBeNull()
  })

  it('refuses acceptance when every seat is already active', async () => {
    const churchId = await makeChurch(1)
    await member(churchId, await makeUser('j'), 'ACTIVE') // the only seat, taken
    const late = await makeUser('k')
    await member(churchId, late, 'INVITED', `tok-k-${RUN}`)

    const result = await acceptWithinSeatLimit(`tok-k-${RUN}`, late)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('seat_limit')
    const row = await prisma.churchMembership.findFirst({ where: { churchId, userId: late } })
    expect(row.status).toBe('INVITED') // not upgraded
  })

  it('treats an unknown, used or mis-addressed token as invalid, not a seat problem', async () => {
    const churchId = await makeChurch(5)
    const userId = await makeUser('l')
    await member(churchId, userId, 'INVITED', `tok-l-${RUN}`)

    // Wrong user for this token.
    const other = await makeUser('m')
    expect(await acceptWithinSeatLimit(`tok-l-${RUN}`, other)).toEqual({ ok: false, reason: 'invalid' })
    // Unknown token.
    expect(await acceptWithinSeatLimit(`nope-${RUN}`, userId)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('resolves two people racing for the last seat to exactly one', async () => {
    const churchId = await makeChurch(1)
    const one = await makeUser('n')
    const two = await makeUser('o')
    await member(churchId, one, 'INVITED', `tok-n-${RUN}`)
    await member(churchId, two, 'INVITED', `tok-o-${RUN}`)

    const [r1, r2] = await Promise.all([
      acceptWithinSeatLimit(`tok-n-${RUN}`, one),
      acceptWithinSeatLimit(`tok-o-${RUN}`, two),
    ])
    const oks = [r1, r2].filter((r) => r.ok)
    expect(oks).toHaveLength(1)
    const active = await prisma.churchMembership.count({ where: { churchId, status: 'ACTIVE' } })
    expect(active).toBe(1)
  })
})
