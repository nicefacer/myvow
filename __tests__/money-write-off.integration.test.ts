/**
 * @jest-environment node
 */

/**
 * Writing off a debt MyVow cannot recover (owner's ruling, 2026-10-20).
 *
 * A chargeback debits a seller the whole amount MyVow lost, so a seller can end
 * up owing more than they ever earned. The owner accepted that, with its
 * remedy: "we shall write off some debts when necessary and bear it."
 *
 * The cases here are the two rules a write-off needs that a general credit
 * could not give it -- you cannot write off what is not owed, and you cannot
 * write off more than is owed -- plus the record saying plainly what happened.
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

const notify = jest.fn()
jest.mock('@/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { writeOffDebt, sellersInDebt } = require('@/lib/money/write-off') as typeof import('@/lib/money/write-off')
const { walletBalance } = require('@/lib/wallet/wallet') as typeof import('@/lib/wallet/wallet')
/* eslint-enable @typescript-eslint/no-require-imports */

const NOW = new Date('2026-12-02T09:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser() {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `wo-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role: 'COACH' },
      select: { id: true },
    })
  ).id
}

/** A seller left owing money, exactly as a chargeback past zero leaves them. */
async function inDebt(owedCents: number) {
  const userId = await makeUser()
  n += 1
  await prisma.shopSellerLedgerEntry.create({
    data: {
      sellerUserId: userId,
      kind: 'CHARGEBACK',
      amountCents: -owedCents,
      walletKind: 'FIAT',
      sourceRef: `chargeback:wo-${n}-${run}`,
      availableAt: NOW,
      note: 'Card dispute on a sale',
    },
  })
  return userId
}

beforeEach(() => notify.mockReset())

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('writing a debt off', () => {
  it('clears the whole debt by default, and says so in the record', async () => {
    const seller = await inDebt(12_000)
    const admin = await makeUser()

    const result = await writeOffDebt({
      adminUserId: admin,
      userId: seller,
      reason: 'the coach left the platform owing a chargeback we cannot recover',
      now: NOW,
    })

    expect(result).toMatchObject({ writtenOffCents: 12_000, balanceBefore: -12_000, balanceAfter: 0 })
    const entry = await prisma.shopSellerLedgerEntry.findUniqueOrThrow({ where: { id: result.entryId } })
    expect(entry.kind).toBe('ADMIN_CREDIT')
    // A year later, the entry says what it was and who decided it.
    expect(entry.note).toContain('Debt written off by MyVow')
    expect(entry.createdByUserId).toBe(admin)
    expect((await walletBalance(seller, NOW)).availableCents).toBe(0)
  })

  it('can clear part of it, leaving the rest owed', async () => {
    const seller = await inDebt(20_000)
    const admin = await makeUser()

    const result = await writeOffDebt({
      adminUserId: admin,
      userId: seller,
      reason: 'half of this one is ours to bear after the dispute fee',
      amountCents: 8_000,
      now: NOW,
    })

    expect(result.writtenOffCents).toBe(8_000)
    expect((await walletBalance(seller, NOW)).availableCents).toBe(-12_000)
  })

  /** A write-off larger than the debt is a gift, and should be typed as one. */
  it('refuses to write off more than is owed', async () => {
    const seller = await inDebt(5_000)
    const admin = await makeUser()
    await expect(
      writeOffDebt({
        adminUserId: admin,
        userId: seller,
        reason: 'trying to hand over more than this seller actually owes',
        amountCents: 9_000,
        now: NOW,
      })
    ).rejects.toThrow(/more than is owed/i)
    expect((await walletBalance(seller, NOW)).availableCents).toBe(-5_000)
  })

  it('refuses a wallet that is not in debt at all', async () => {
    const seller = await makeUser()
    const admin = await makeUser()
    await expect(
      writeOffDebt({ adminUserId: admin, userId: seller, reason: 'nothing here is owed to anybody', now: NOW })
    ).rejects.toThrow(/nothing to write off/i)
  })

  it('insists on a reason somebody could audit', async () => {
    const seller = await inDebt(1_000)
    const admin = await makeUser()
    await expect(
      writeOffDebt({ adminUserId: admin, userId: seller, reason: 'because', now: NOW })
    ).rejects.toThrow(/Say why/i)
  })

  it('tells the seller their wallet was credited', async () => {
    const seller = await inDebt(3_000)
    const admin = await makeUser()
    await writeOffDebt({ adminUserId: admin, userId: seller, reason: 'written off after the appeal', now: NOW })
    const notice = notify.mock.calls.map((c) => c[0]).find((x: { userId: string }) => x.userId === seller)
    expect(notice.message).toContain('written off')
  })
})

describe('the list of debts', () => {
  it('names the sellers in debt, worst first, and nobody else', async () => {
    const small = await inDebt(1_500)
    const large = await inDebt(90_000)
    const clear = await makeUser()

    const debts = await sellersInDebt({ now: NOW })
    const ids = debts.map((d) => d.userId)
    expect(ids).toContain(small)
    expect(ids).toContain(large)
    expect(ids).not.toContain(clear)
    expect(ids.indexOf(large)).toBeLessThan(ids.indexOf(small))
    expect(debts.find((d) => d.userId === large)?.owedCents).toBe(90_000)
  })

  it('drops a seller once their debt is written off', async () => {
    const seller = await inDebt(4_000)
    const admin = await makeUser()
    await writeOffDebt({ adminUserId: admin, userId: seller, reason: 'cleared after a long chase', now: NOW })
    expect((await sellersInDebt({ now: NOW })).map((d) => d.userId)).not.toContain(seller)
  })
})
