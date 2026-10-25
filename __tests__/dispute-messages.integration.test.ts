/**
 * @jest-environment node
 */

/**
 * The claim thread against a real database (plan task B3, amendment M4).
 *
 * The chat is the surface where a buyer and a seller actually settle, so its
 * access rules carry the weight: only the two of them and an administrator can
 * see it, the author's side is derived rather than claimed, and the thread
 * closes when the claim does -- so neither the loser can argue afterwards nor
 * a seller lean on a buyer who has just been refunded.
 *
 * Run `npm run test:db:reset` first.
 */
export {}

jest.setTimeout(30_000)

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
const { postMessage, readThread, threadSummary, DisputeThreadRefused } =
  require('@/lib/disputes/messages') as typeof import('@/lib/disputes/messages')
const { decryptFromBytes } = require('@/lib/encryption') as typeof import('@/lib/encryption')
/* eslint-enable @typescript-eslint/no-require-imports */

const FILED = new Date('2026-10-19T16:00:00Z')
const HOUR = 3_600_000

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function disputedSession(status: 'AWAITING_COUNSELOR' | 'RESOLVED' | 'WITHDRAWN' = 'AWAITING_COUNSELOR') {
  n += 1
  const buyer = await prisma.user.create({
    data: { email: `dm-b-${n}-${run}@example.test`, firstName: 'B', lastName: `N${n}`, role: 'MEMBER' },
    select: { id: true, subjectId: true },
  })
  const sellerUser = await prisma.user.create({
    data: { email: `dm-s-${n}-${run}@example.test`, firstName: 'S', lastName: `N${n}`, role: 'COACH' },
    select: { id: true },
  })
  const admin = await prisma.user.create({
    data: { email: `dm-a-${n}-${run}@example.test`, firstName: 'A', lastName: `N${n}`, role: 'ADMIN' },
    select: { id: true },
  })
  const stranger = await prisma.user.create({
    data: { email: `dm-x-${n}-${run}@example.test`, firstName: 'X', lastName: `N${n}`, role: 'MEMBER' },
    select: { id: true },
  })
  const counselor = await prisma.counselor.create({
    data: {
      userId: sellerUser.id,
      providerType: 'PASTORAL_COACH',
      firstName: 'C',
      lastName: `N${n}`,
      emailAddress: `dm-c-${n}-${run}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      payoutsEnabled: false,
    },
    select: { id: true },
  })
  const escrow = await prisma.escrowTransaction.create({
    data: {
      subjectId: buyer.subjectId,
      counselorId: counselor.id,
      sourceCurrency: 'USD',
      targetCurrency: 'USD',
      grossAmountSourceCents: 10_000,
      grossAmountTargetCents: 10_000,
      platformFeeBps: 1_700,
      platformTakeCents: 1_700,
      counselorPayoutCents: 8_300,
      gatewayPaymentRef: `pi_dm_${n}_${run}`,
      status: 'DISPUTED',
    },
    select: { id: true },
  })
  const claim = await prisma.disputeClaim.create({
    data: {
      escrowId: escrow.id,
      surfaceId: escrow.id,
      claimType: 'QUALITY_SHORTFALL',
      requestedRefundBps: 5_000,
      encryptedClientStatement: Buffer.from('sealed'),
      counselorReplyDueAt: new Date(FILED.getTime() + 48 * HOUR),
      status,
    },
    select: { id: true },
  })
  return {
    claimId: claim.id,
    buyerUserId: buyer.id,
    sellerUserId: sellerUser.id,
    adminUserId: admin.id,
    strangerUserId: stranger.id,
  }
}

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('writing to a claim thread', () => {
  it('derives the author side from who is asking, and encrypts the body', async () => {
    const s = await disputedSession()

    const fromBuyer = await postMessage({
      claimId: s.claimId,
      authorUserId: s.buyerUserId,
      body: 'The second session never covered what we agreed in the brief.',
    })
    const fromSeller = await postMessage({
      claimId: s.claimId,
      authorUserId: s.sellerUserId,
      body: 'It did, and here is where in my notes it was covered.',
    })

    expect(fromBuyer.authorRole).toBe('BUYER')
    expect(fromSeller.authorRole).toBe('SELLER')
    const rows = await prisma.disputeMessage.findMany({ where: { claimId: s.claimId }, orderBy: { createdAt: 'asc' } })
    expect(rows).toHaveLength(2)
    // Encrypted at rest, and readable back through the same key.
    expect(Buffer.from(rows[0].encryptedBody).toString('utf8')).not.toContain('second session')
    expect(decryptFromBytes(Buffer.from(rows[0].encryptedBody))).toContain('second session')
  })

  it('lets an administrator write once it is theirs to decide', async () => {
    const s = await disputedSession()
    const posted = await postMessage({
      claimId: s.claimId,
      authorUserId: s.adminUserId,
      body: 'Could each of you point me at the part of the scope you are relying on?',
    })
    expect(posted.authorRole).toBe('ADMIN')
  })

  it('tells a stranger nothing, with the same answer as a claim that does not exist', async () => {
    const s = await disputedSession()
    await expect(
      postMessage({ claimId: s.claimId, authorUserId: s.strangerUserId, body: 'let me in' })
    ).rejects.toMatchObject({ code: 'NOT_YOURS', status: 404 })
    await expect(
      readThread({ claimId: s.claimId, readerUserId: s.strangerUserId })
    ).rejects.toMatchObject({ code: 'NOT_YOURS', status: 404 })
    await expect(
      readThread({ claimId: '11111111-1111-1111-1111-111111111111', readerUserId: s.strangerUserId })
    ).rejects.toBeInstanceOf(DisputeThreadRefused)
  })

  it('refuses an empty or enormous message', async () => {
    const s = await disputedSession()
    for (const body of ['', '   ', 'x'.repeat(4001)]) {
      await expect(postMessage({ claimId: s.claimId, authorUserId: s.buyerUserId, body })).rejects.toMatchObject({
        code: 'BAD_BODY',
        status: 400,
      })
    }
  })

  /**
   * Once the money is decided the thread is a record, not a conversation.
   * Leaving it open lets the side that lost keep arguing, and lets a seller
   * press a buyer who has just been refunded.
   */
  it('closes the thread when the claim ends, and still lets both sides read it', async () => {
    for (const ending of ['RESOLVED', 'WITHDRAWN'] as const) {
      const s = await disputedSession('AWAITING_COUNSELOR')
      await postMessage({ claimId: s.claimId, authorUserId: s.buyerUserId, body: 'Said while it was still open.' })
      await prisma.disputeClaim.update({ where: { id: s.claimId }, data: { status: ending } })

      await expect(
        postMessage({ claimId: s.claimId, authorUserId: s.sellerUserId, body: 'One more thing, after the fact.' })
      ).rejects.toMatchObject({ code: 'CLOSED', status: 409 })

      const thread = await readThread({ claimId: s.claimId, readerUserId: s.sellerUserId })
      expect(thread.open).toBe(false)
      expect(thread.messages).toHaveLength(1)
    }
  })
})

describe('reading a claim thread', () => {
  it('returns it oldest first, saying which messages are the reader own', async () => {
    const s = await disputedSession()
    await postMessage({ claimId: s.claimId, authorUserId: s.buyerUserId, body: 'First, from the client.' })
    await postMessage({ claimId: s.claimId, authorUserId: s.sellerUserId, body: 'Second, from the coach.' })

    const asBuyer = await readThread({ claimId: s.claimId, readerUserId: s.buyerUserId })
    expect(asBuyer.role).toBe('BUYER')
    expect(asBuyer.open).toBe(true)
    expect(asBuyer.messages.map((m) => m.body)).toEqual(['First, from the client.', 'Second, from the coach.'])
    expect(asBuyer.messages.map((m) => m.mine)).toEqual([true, false])

    const asSeller = await readThread({ claimId: s.claimId, readerUserId: s.sellerUserId })
    expect(asSeller.messages.map((m) => m.mine)).toEqual([false, true])
  })

  it('renders a message it cannot decrypt rather than hiding the record', async () => {
    const s = await disputedSession()
    await prisma.disputeMessage.create({
      data: {
        claimId: s.claimId,
        authorRole: 'BUYER',
        authorUserId: s.buyerUserId,
        encryptedBody: Buffer.from('not actually encrypted'),
      },
    })
    await postMessage({ claimId: s.claimId, authorUserId: s.sellerUserId, body: 'A readable reply after it.' })

    const thread = await readThread({ claimId: s.claimId, readerUserId: s.adminUserId })
    expect(thread.messages[0].body).toBe('(this message could not be decrypted)')
    expect(thread.messages[1].body).toBe('A readable reply after it.')
  })
})

describe('the thread summary a reviewer sees', () => {
  it('counts what each side wrote, so an escalation shows whether they talked', async () => {
    const s = await disputedSession()
    await postMessage({ claimId: s.claimId, authorUserId: s.buyerUserId, body: 'One from the client.' })
    await postMessage({ claimId: s.claimId, authorUserId: s.buyerUserId, body: 'And another.' })
    await postMessage({ claimId: s.claimId, authorUserId: s.sellerUserId, body: 'One from the coach.' })

    expect(await threadSummary(s.claimId)).toEqual({ BUYER: 2, SELLER: 1, ADMIN: 0 })
  })

  it('is all zeroes for a claim nobody said anything on', async () => {
    const s = await disputedSession()
    expect(await threadSummary(s.claimId)).toEqual({ BUYER: 0, SELLER: 0, ADMIN: 0 })
  })
})
