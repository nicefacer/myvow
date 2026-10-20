/**
 * @jest-environment node
 */

/**
 * The conduct track against a real database (plan task C2, amendment M3).
 *
 * Three consequences, each applied by a named human: a warning, a restriction,
 * removal. Never a fine, never a forfeiture, and never anything that reaches a
 * refund -- which the import-level test (conduct-separation.test.ts) pins and
 * these cases pin in behaviour.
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
const {
  reportConduct,
  pendingConductReports,
  decideConductReport,
  applyConductAction,
  liftConductAction,
  activeConductActions,
  ConductRefused,
} = require('@/lib/moderation/conduct') as typeof import('@/lib/moderation/conduct')
const { decryptFromBytes } = require('@/lib/encryption') as typeof import('@/lib/encryption')
/* eslint-enable @typescript-eslint/no-require-imports */

const NOW = new Date('2026-12-02T09:00:00Z')
const LATER = new Date('2026-12-20T09:00:00Z')

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: 'MEMBER' | 'COACH' | 'ADMIN' = 'MEMBER') {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `cd-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true, role: true },
    })
  )
}

const DETAIL = 'They swore at me repeatedly in the chat and would not stop when I asked.'

beforeEach(() => notify.mockReset())

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('reporting somebody', () => {
  it('records it encrypted, tells staff, and tells the person reported nothing yet', async () => {
    const reporter = await makeUser()
    const about = await makeUser('COACH')
    const admin = await makeUser('ADMIN')

    const { reportId } = await reportConduct({
      reporterUserId: reporter.id,
      aboutUserId: about.id,
      detail: DETAIL,
      contextKind: 'claim',
      contextId: 'claim-123',
      now: NOW,
    })

    const row = await prisma.conductReport.findUniqueOrThrow({ where: { id: reportId } })
    expect(row).toMatchObject({ status: 'OPEN', reporterUserId: reporter.id, aboutUserId: about.id })
    expect(Buffer.from(row.encryptedDetail).toString('utf8')).not.toContain('swore')
    expect(decryptFromBytes(Buffer.from(row.encryptedDetail))).toContain('swore')

    const told = notify.mock.calls.map((c) => c[0])
    expect(told.some((x: { userId: string }) => x.userId === admin.id)).toBe(true)
    // A report is not itself a finding: telling the subject before anybody has
    // read it is how reporting becomes retaliation.
    expect(told.some((x: { userId: string }) => x.userId === about.id)).toBe(false)
    // And the staff notice says the thing people assume otherwise.
    const adminNotice = told.find((x: { userId: string }) => x.userId === admin.id)
    expect(adminNotice.message).toMatch(/cannot change any refund, payout or dispute/i)
  })

  it('refuses a report about nobody, or about yourself', async () => {
    const reporter = await makeUser()
    await expect(
      reportConduct({ reporterUserId: reporter.id, aboutUserId: reporter.id, detail: DETAIL, now: NOW })
    ).rejects.toMatchObject({ code: 'SELF', status: 400 })
    await expect(
      reportConduct({ reporterUserId: reporter.id, aboutUserId: 'nobody-at-all', detail: DETAIL, now: NOW })
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })
  })

  it('insists on enough detail for a person to act on', async () => {
    const reporter = await makeUser()
    const about = await makeUser()
    await expect(
      reportConduct({ reporterUserId: reporter.id, aboutUserId: about.id, detail: 'rude', now: NOW })
    ).rejects.toBeInstanceOf(ConductRefused)
  })
})

describe('the queue and the decision', () => {
  it('is readable by an administrator and nobody else', async () => {
    const reporter = await makeUser()
    const about = await makeUser()
    const admin = await makeUser('ADMIN')
    const { reportId } = await reportConduct({ reporterUserId: reporter.id, aboutUserId: about.id, detail: DETAIL, now: NOW })

    const queue = await pendingConductReports(admin)
    // This run's own report, not whatever is oldest in the queue: each test
    // run wraps a fresh PHI data key, so a row an earlier run left behind
    // cannot be decrypted by this one and says so instead.
    const mine = queue.find((r) => r.id === reportId)
    expect(mine).toBeDefined()
    expect(mine?.detail).toContain('swore')

    for (const role of ['MEMBER', 'COACH', 'STAFF']) {
      await expect(pendingConductReports({ id: 'someone', role })).rejects.toMatchObject({ status: 403 })
    }
  })

  it('dismisses a report, tells the person, and takes nothing away', async () => {
    const reporter = await makeUser()
    const about = await makeUser()
    const admin = await makeUser('ADMIN')
    const { reportId } = await reportConduct({ reporterUserId: reporter.id, aboutUserId: about.id, detail: DETAIL, now: NOW })
    notify.mockReset()

    const decided = await decideConductReport({
      reportId,
      moderator: admin,
      outcome: 'Read the thread in full; the exchange was heated but nothing here needs an action.',
      now: NOW,
    })

    expect(decided).toEqual({ status: 'DISMISSED', actionId: null })
    expect(await activeConductActions(about.id, NOW)).toEqual([])
    const notice = notify.mock.calls.map((c) => c[0]).find((x: { userId: string }) => x.userId === about.id)
    expect(notice.message).toMatch(/nothing about your money/i)
  })

  it('applies a warning, under the name of whoever decided it', async () => {
    const reporter = await makeUser()
    const about = await makeUser()
    const admin = await makeUser('ADMIN')
    const { reportId } = await reportConduct({ reporterUserId: reporter.id, aboutUserId: about.id, detail: DETAIL, now: NOW })

    const decided = await decideConductReport({
      reportId,
      moderator: admin,
      outcome: 'Swearing at another member is a breach of section 5a. This is a formal warning.',
      kind: 'WARNING',
      now: NOW,
    })

    expect(decided.status).toBe('ACTIONED')
    const action = await prisma.conductAction.findUniqueOrThrow({ where: { id: decided.actionId as string } })
    expect(action).toMatchObject({ userId: about.id, kind: 'WARNING', appliedByUserId: admin.id })
    expect(decryptFromBytes(Buffer.from(action.encryptedReason))).toContain('section 5a')
    // A warning is not a restriction: nothing is taken away.
    expect(await activeConductActions(about.id, NOW)).toEqual([])
  })

  it('cannot be decided twice', async () => {
    const reporter = await makeUser()
    const about = await makeUser()
    const admin = await makeUser('ADMIN')
    const { reportId } = await reportConduct({ reporterUserId: reporter.id, aboutUserId: about.id, detail: DETAIL, now: NOW })
    await decideConductReport({ reportId, moderator: admin, outcome: 'Decided once, with a reason.', now: NOW })
    await expect(
      decideConductReport({ reportId, moderator: admin, outcome: 'And decided again, which must not stand.', now: NOW })
    ).rejects.toMatchObject({ code: 'ALREADY_DECIDED', status: 409 })
  })

  it('is refused to anybody who is not an administrator', async () => {
    const reporter = await makeUser()
    const about = await makeUser()
    const admin = await makeUser('ADMIN')
    const { reportId } = await reportConduct({ reporterUserId: reporter.id, aboutUserId: about.id, detail: DETAIL, now: NOW })
    await expect(
      decideConductReport({
        reportId,
        moderator: { id: reporter.id, role: 'MEMBER' },
        outcome: 'A member deciding a report about somebody else.',
        now: NOW,
      })
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('restrictions and removal', () => {
  it('restricts for a while, and the restriction lapses on its own', async () => {
    const about = await makeUser()
    const admin = await makeUser('ADMIN')

    await applyConductAction({
      userId: about.id,
      kind: 'RESTRICTION',
      reason: 'A week away from the community after repeated personal abuse in a thread.',
      moderator: admin,
      expiresAt: new Date(NOW.getTime() + 7 * 86_400_000),
      now: NOW,
    })

    expect(await activeConductActions(about.id, NOW)).toEqual(['RESTRICTION'])
    expect(await activeConductActions(about.id, LATER)).toEqual([])
  })

  it('removes an account, and removal does not lapse', async () => {
    const about = await makeUser()
    const admin = await makeUser('ADMIN')
    await applyConductAction({
      userId: about.id,
      kind: 'REMOVAL',
      reason: 'Stalking another member after being told to stop. Removed from the platform.',
      moderator: admin,
      now: NOW,
    })
    expect(await activeConductActions(about.id, LATER)).toEqual(['REMOVAL'])
  })

  it('can be lifted early, by a named person', async () => {
    const about = await makeUser()
    const admin = await makeUser('ADMIN')
    const { actionId } = await applyConductAction({
      userId: about.id,
      kind: 'RESTRICTION',
      reason: 'A restriction that is about to be lifted after an appeal was upheld.',
      moderator: admin,
      expiresAt: new Date(NOW.getTime() + 30 * 86_400_000),
      now: NOW,
    })

    expect(await liftConductAction({ actionId, moderator: admin, now: NOW })).toBe(true)
    expect(await activeConductActions(about.id, NOW)).toEqual([])
    const row = await prisma.conductAction.findUniqueOrThrow({ where: { id: actionId } })
    expect(row.liftedByUserId).toBe(admin.id)
  })

  it('tells the person what it does not change', async () => {
    const about = await makeUser()
    const admin = await makeUser('ADMIN')
    notify.mockReset()
    await applyConductAction({
      userId: about.id,
      kind: 'RESTRICTION',
      reason: 'Restricted from messaging for two weeks after abusive messages to a coach.',
      moderator: admin,
      now: NOW,
    })
    const notice = notify.mock.calls.map((c) => c[0]).find((x: { userId: string }) => x.userId === about.id)
    expect(notice.message).toMatch(/does not change any refund, payout or dispute/i)
    expect(notice.message).toMatch(/ask for it to be reviewed/i)
  })

  it('refuses a moderator actioning their own account', async () => {
    const admin = await makeUser('ADMIN')
    await expect(
      applyConductAction({
        userId: admin.id,
        kind: 'WARNING',
        reason: 'An administrator warning themselves, which is not a thing.',
        moderator: admin,
        now: NOW,
      })
    ).rejects.toMatchObject({ code: 'SELF' })
  })
})
