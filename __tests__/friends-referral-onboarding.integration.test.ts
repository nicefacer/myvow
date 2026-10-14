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

const sendReferralJoinedEmail = jest.fn(async (_arg: unknown) => undefined)
jest.mock('@/lib/email', () => ({ sendReferralJoinedEmail: (arg: unknown) => sendReferralJoinedEmail(arg) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { getOrCreateReferralLinks } = require('@/lib/referrals')
const { linkReferredFriend, invitedBy } = require('@/lib/friends/referral-onboarding')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUser(displayName?: string) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: {
      email: `fro-${suffix}@test.invalid`,
      firstName: 'Fro',
      lastName: 'Test',
      displayName: displayName ?? null,
    },
    select: { id: true, email: true, displayName: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})
beforeEach(() => {
  sendReferralJoinedEmail.mockClear()
})

describe('linkReferredFriend', () => {
  it('creates a mutual Follow both ways, a Notification for the inviter, and sends the email', async () => {
    const inviter = await makeUser('Inviter One')
    const joiner = await makeUser('Joiner One')
    const [link] = await getOrCreateReferralLinks(inviter.id)

    await linkReferredFriend(joiner.id, link.code)

    const forward = await prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: inviter.id, followingId: joiner.id } },
    })
    const backward = await prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: joiner.id, followingId: inviter.id } },
    })
    expect(forward).not.toBeNull()
    expect(backward).not.toBeNull()

    const notification = await prisma.notification.findFirst({ where: { userId: inviter.id } })
    expect(notification).not.toBeNull()
    expect(notification?.message).toContain('Joiner One')

    expect(sendReferralJoinedEmail).toHaveBeenCalledTimes(1)
    expect(sendReferralJoinedEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: inviter.email, inviterName: 'Inviter One', joinerName: 'Joiner One' })
    )
  })

  it('is idempotent on re-run -- no duplicate follow rows', async () => {
    const inviter = await makeUser('Inviter Two')
    const joiner = await makeUser('Joiner Two')
    const [link] = await getOrCreateReferralLinks(inviter.id)

    await linkReferredFriend(joiner.id, link.code)
    await linkReferredFriend(joiner.id, link.code)

    const forwardCount = await prisma.follow.count({ where: { followerId: inviter.id, followingId: joiner.id } })
    const backwardCount = await prisma.follow.count({ where: { followerId: joiner.id, followingId: inviter.id } })
    expect(forwardCount).toBe(1)
    expect(backwardCount).toBe(1)
  })

  it('referralCode null -> no-op, never throws', async () => {
    const joiner = await makeUser('Joiner Three')
    await expect(linkReferredFriend(joiner.id, null)).resolves.toBeUndefined()
    const follows = await prisma.follow.count({ where: { followingId: joiner.id } })
    expect(follows).toBe(0)
    expect(sendReferralJoinedEmail).not.toHaveBeenCalled()
  })

  it('an invalid/made-up code -> no-op, never throws', async () => {
    const joiner = await makeUser('Joiner Four')
    await expect(linkReferredFriend(joiner.id, 'NOTAREALCODE')).resolves.toBeUndefined()
    const follows = await prisma.follow.count({ where: { followingId: joiner.id } })
    expect(follows).toBe(0)
    expect(sendReferralJoinedEmail).not.toHaveBeenCalled()
  })

  it('self-referral -> no self-follow, never throws', async () => {
    const user = await makeUser('Self Referrer')
    const [link] = await getOrCreateReferralLinks(user.id)

    await expect(linkReferredFriend(user.id, link.code)).resolves.toBeUndefined()

    const selfFollow = await prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: user.id, followingId: user.id } },
    })
    expect(selfFollow).toBeNull()
    expect(sendReferralJoinedEmail).not.toHaveBeenCalled()
  })

  it('never throws even when a downstream dependency (email) errors', async () => {
    const inviter = await makeUser('Inviter Five')
    const joiner = await makeUser('Joiner Five')
    const [link] = await getOrCreateReferralLinks(inviter.id)

    sendReferralJoinedEmail.mockImplementationOnce(async () => {
      throw new Error('SMTP down')
    })

    await expect(linkReferredFriend(joiner.id, link.code)).resolves.toBeUndefined()

    // The follow + notification writes still happened before the email step
    // failed -- but the call as a whole must resolve, not reject.
    const forward = await prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: inviter.id, followingId: joiner.id } },
    })
    expect(forward).not.toBeNull()
  })
})

describe('invitedBy', () => {
  it('returns the inviter public name when a referral attribution exists', async () => {
    const inviter = await makeUser('Public Name Inviter')
    const joiner = await makeUser('Attributed Joiner')
    const [link] = await getOrCreateReferralLinks(inviter.id)

    // recordReferralConversion is what actually writes ReferralAttribution;
    // reuse it here rather than reaching into the table directly.
    const { recordReferralConversion } = require('@/lib/referrals')
    await recordReferralConversion(link.code, joiner.id)

    const result = await invitedBy(joiner.id)
    expect(result).toEqual({ id: inviter.id, name: 'Public Name Inviter' })
  })

  it('returns null when there is no attribution', async () => {
    const user = await makeUser('Lonely User')
    expect(await invitedBy(user.id)).toBeNull()
  })

  it('falls back to "Member" when the inviter has no displayName', async () => {
    const inviter = await makeUser() // no displayName
    const joiner = await makeUser('Another Joiner')
    const [link] = await getOrCreateReferralLinks(inviter.id)
    const { recordReferralConversion } = require('@/lib/referrals')
    await recordReferralConversion(link.code, joiner.id)

    const result = await invitedBy(joiner.id)
    expect(result).toEqual({ id: inviter.id, name: 'Member' })
  })
})
