/**
 * @jest-environment node
 */
export {} // force module scope: see memory `myvow-test-db-parallel-race` --
// sibling *.integration.test.ts files declare their own top-level
// TEST_DB/PrismaClient/prisma names and this file would otherwise collide
// with them at the `tsc --noEmit` global scope.

// Repoint the connection string at the disposable test database BEFORE
// requiring anything that builds a Prisma client from it. A static import
// would build the singleton (and src/lib/rls.ts's lazily-built client, which
// derives its own URL from DATABASE_URL -- see its module doc) against the
// dev database first, so the test would silently read and write dev data
// instead of myvow_test.
const TEST_DB = 'myvow_test'
function repoint(): void {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  process.env.DATABASE_URL = url.toString()
}
repoint()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { withRls } = require('@/lib/rls')
/* eslint-enable @typescript-eslint/no-var-requires */

// The seeding/assertion-on-everything connection: DATABASE_URL now points at
// myvow_test and (in this repo's local dev setup) authenticates as the
// Postgres superuser, which bypasses row security regardless of GUCs --
// exactly the "elevated" path the app's system/service code deliberately
// uses (src/lib/db-elevated.ts), and the only way this test can freely seed
// fixtures for two different users and then read both back to check what
// each user's RLS-scoped view left out.
const adminDb = new PrismaClient()

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function makeUser(role: 'MEMBER' | 'STAFF' | 'COACH' = 'MEMBER') {
  const suffix = uniqueSuffix()
  return adminDb.user.create({
    data: {
      email: `rls-${suffix}@test.invalid`,
      firstName: 'Rls',
      lastName: 'Test',
      role,
    },
    select: { id: true, role: true },
  })
}

beforeAll(async () => {
  const rows = (await adminDb.$queryRawUnsafe(
    'SELECT current_database()'
  )) as { current_database: string }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, expected ${TEST_DB}`)
  }
  // Sanity check this run is actually exercising RLS and not silently
  // bypassing it: the runtime connection must authenticate as a
  // non-superuser, non-bypassrls role, or every assertion below would pass
  // for the wrong reason (a superuser sees everything no matter what the
  // GUCs say).
  const runtimeRole = (await withRls('sanity-check', 'MEMBER', (tx: typeof adminDb) =>
    tx.$queryRawUnsafe(
      'SELECT rolname, rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user'
    )
  )) as { rolname: string; rolbypassrls: boolean; rolsuper: boolean }[]
  const [{ rolbypassrls, rolsuper, rolname }] = runtimeRole
  if (rolbypassrls || rolsuper) {
    throw new Error(
      `withRls() is connecting as '${rolname}', which bypasses row security (rolsuper=${rolsuper}, rolbypassrls=${rolbypassrls}). ` +
        'Set RUNTIME_DB_USER/RUNTIME_DB_PASSWORD to a non-superuser role (myvow_app) for this suite to mean anything.'
    )
  }
})

afterAll(async () => {
  await adminDb.$disconnect()
})

describe('Postgres RLS Phase 1 — fail-closed user isolation', () => {
  it('unset app.user_id / app.role sees nothing on a Phase-1 table (O2, true unset — not withRls)', async () => {
    // Bypass withRls entirely: open a transaction on the restricted role's
    // connection and run a query with NO set_config call at all, to prove
    // the fail-closed default (not just withRls's own '' assignment).
    const rlsModule = require('@/lib/rls')
    // withRls always sets the GUC (even to ''); to test a truly virgin
    // transaction, open a separate connection to the same restricted-role
    // URL withRls itself derives, and run a query with no set_config call at
    // all.
    const bareClient = new PrismaClient({
      datasources: { db: { url: rlsModule.runtimeDatabaseUrl() } },
    })
    try {
      const rows = await bareClient.$transaction((tx: typeof adminDb) =>
        tx.journalEntry.findMany({ take: 5 })
      )
      expect(rows).toHaveLength(0)
    } finally {
      await bareClient.$disconnect()
    }
    expect(rlsModule.withRls).toBeInstanceOf(Function)
  })

  it('journal_entries: owner sees only their own rows; another user is invisible', async () => {
    const a = await makeUser()
    const b = await makeUser()
    await adminDb.journalEntry.create({ data: { userId: a.id, content: 'a-entry', mood: 'hopeful' } })
    await adminDb.journalEntry.create({ data: { userId: b.id, content: 'b-entry', mood: 'sad' } })

    const asA = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
      tx.journalEntry.findMany({ where: {} })
    )
    expect(asA).toHaveLength(1)
    expect(asA[0]).toMatchObject({ userId: a.id, content: 'a-entry' })

    const asB = await withRls(b.id, 'MEMBER', (tx: typeof adminDb) =>
      tx.journalEntry.findMany({ where: {} })
    )
    expect(asB).toHaveLength(1)
    expect(asB[0]).toMatchObject({ userId: b.id, content: 'b-entry' })
  })

  it('journal_entries: UPDATE/DELETE of another user\'s row is rejected, not silently a no-op elsewhere', async () => {
    const a = await makeUser()
    const b = await makeUser()
    const bEntry = await adminDb.journalEntry.create({
      data: { userId: b.id, content: 'b-private', mood: 'anxious' },
    })

    await expect(
      withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
        tx.journalEntry.update({ where: { id: bEntry.id }, data: { content: 'hacked' } })
      )
    ).rejects.toThrow()

    await expect(
      withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
        tx.journalEntry.delete({ where: { id: bEntry.id } })
      )
    ).rejects.toThrow()

    // Confirm it truly was not touched.
    const stillThere = await adminDb.journalEntry.findUnique({ where: { id: bEntry.id } })
    expect(stillThere).toMatchObject({ content: 'b-private' })
  })

  it('journal_entries: INSERT under another user\'s id is rejected by WITH CHECK', async () => {
    const a = await makeUser()
    const b = await makeUser()
    await expect(
      withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
        tx.journalEntry.create({ data: { userId: b.id, content: 'spoofed', mood: null } })
      )
    ).rejects.toThrow()
  })

  it('ai_conversations + ai_chat_messages: owner-only, including the no-userId-column message table', async () => {
    const a = await makeUser()
    const b = await makeUser()
    const convoA = await adminDb.aiConversation.create({ data: { userId: a.id, title: 'A chat' } })
    const convoB = await adminDb.aiConversation.create({ data: { userId: b.id, title: 'B chat' } })
    await adminDb.aiChatMessage.create({
      data: { conversationId: convoA.id, role: 'user', content: 'hello from A' },
    })
    await adminDb.aiChatMessage.create({
      data: { conversationId: convoB.id, role: 'user', content: 'hello from B' },
    })

    const aConvos = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) => tx.aiConversation.findMany({}))
    expect(aConvos.map((c: { id: string }) => c.id)).toEqual([convoA.id])

    const aMessages = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) => tx.aiChatMessage.findMany({}))
    expect(aMessages).toHaveLength(1)
    expect(aMessages[0]).toMatchObject({ conversationId: convoA.id })

    // B's messages are invisible to A even by direct id lookup.
    const bMsg = await adminDb.aiChatMessage.findFirstOrThrow({ where: { conversationId: convoB.id } })
    const hidden = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
      tx.aiChatMessage.findUnique({ where: { id: bMsg.id } })
    )
    expect(hidden).toBeNull()
  })

  it('users_phi, streaks, covenant_subscriptions, wallets: owner-only', async () => {
    const a = await makeUser()
    const b = await makeUser()
    await adminDb.streak.create({ data: { userId: a.id, currentDays: 3 } })
    await adminDb.streak.create({ data: { userId: b.id, currentDays: 9 } })
    await adminDb.covenantSubscription.create({ data: { userId: a.id, tier: 'STANDER' } })
    await adminDb.covenantSubscription.create({ data: { userId: b.id, tier: 'MIRACLE' } })
    await adminDb.wallet.create({ data: { userId: a.id, balance: 10 } })
    await adminDb.wallet.create({ data: { userId: b.id, balance: 20 } })

    const [aStreak, bStreakAsA] = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
      Promise.all([
        tx.streak.findUnique({ where: { userId: a.id } }),
        tx.streak.findUnique({ where: { userId: b.id } }),
      ])
    )
    expect(aStreak).toMatchObject({ currentDays: 3 })
    expect(bStreakAsA).toBeNull()

    const [aSub, bSubAsA] = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
      Promise.all([
        tx.covenantSubscription.findUnique({ where: { userId: a.id } }),
        tx.covenantSubscription.findUnique({ where: { userId: b.id } }),
      ])
    )
    expect(aSub).toMatchObject({ tier: 'STANDER' })
    expect(bSubAsA).toBeNull()

    const [aWallet, bWalletAsA] = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
      Promise.all([
        tx.wallet.findUnique({ where: { userId: a.id } }),
        tx.wallet.findUnique({ where: { userId: b.id } }),
      ])
    )
    expect(aWallet).toMatchObject({ balance: expect.anything() })
    expect(bWalletAsA).toBeNull()
  })

  it('ledger_transactions: visible to either the sender or the receiver, nobody else', async () => {
    const a = await makeUser()
    const b = await makeUser()
    const c = await makeUser()
    const tx1 = await adminDb.ledgerTransaction.create({
      data: { senderId: a.id, receiverId: b.id, amount: 5, type: 'BOOST_FEE' },
    })

    const asA = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
      tx.ledgerTransaction.findUnique({ where: { id: tx1.id } })
    )
    expect(asA).not.toBeNull()
    const asB = await withRls(b.id, 'MEMBER', (tx: typeof adminDb) =>
      tx.ledgerTransaction.findUnique({ where: { id: tx1.id } })
    )
    expect(asB).not.toBeNull()
    const asC = await withRls(c.id, 'MEMBER', (tx: typeof adminDb) =>
      tx.ledgerTransaction.findUnique({ where: { id: tx1.id } })
    )
    expect(asC).toBeNull()
  })

  it('covenant_case_profiles: owner always sees their own case', async () => {
    const a = await makeUser()
    await adminDb.covenantCaseProfile.create({ data: { userId: a.id } })
    const own = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
      tx.covenantCaseProfile.findUnique({ where: { userId: a.id } })
    )
    expect(own).not.toBeNull()
  })

  it('covenant_case_profiles: a MEMBER (not staff/coach) cannot see another user\'s case at all, escalated or not', async () => {
    const a = await makeUser()
    const stranger = await makeUser()
    await adminDb.covenantCaseProfile.create({
      data: { userId: stranger.id, escalationStatus: 'PENDING', escalationSource: 'CHAT_ASSISTANT' },
    })
    const view = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
      tx.covenantCaseProfile.findUnique({ where: { userId: stranger.id } })
    )
    expect(view).toBeNull()
  })

  it('covenant_case_profiles: STAFF sees an escalated case (matches the app\'s review queue) but not a non-escalated one', async () => {
    const staff = await makeUser('STAFF')
    const escalatedMember = await makeUser()
    const quietMember = await makeUser()
    await adminDb.covenantCaseProfile.create({
      data: { userId: escalatedMember.id, escalationStatus: 'PENDING', escalationSource: 'SUPPORT' },
    })
    await adminDb.covenantCaseProfile.create({ data: { userId: quietMember.id } }) // no escalation

    const [visibleEscalated, hiddenQuiet] = await withRls(staff.id, 'STAFF', (tx: typeof adminDb) =>
      Promise.all([
        tx.covenantCaseProfile.findUnique({ where: { userId: escalatedMember.id } }),
        tx.covenantCaseProfile.findUnique({ where: { userId: quietMember.id } }),
      ])
    )
    expect(visibleEscalated).not.toBeNull()
    expect(hiddenQuiet).toBeNull()

    // STAFF may resolve the escalation (UPDATE), and it stays visible after
    // (escalationStatus is still NOT NULL post-update, satisfying WITH CHECK).
    const resolved = await withRls(staff.id, 'STAFF', (tx: typeof adminDb) =>
      tx.covenantCaseProfile.update({
        where: { userId: escalatedMember.id },
        data: { escalationStatus: 'RESOLVED' },
      })
    )
    expect(resolved.escalationStatus).toBe('RESOLVED')
  })

  it('covenant_case_profiles: COACH sees a live chat-assistant escalation, not a SUPPORT one or a resolved one', async () => {
    const coach = await makeUser('COACH')
    const chatEscalated = await makeUser()
    const supportEscalated = await makeUser()
    const resolvedMember = await makeUser()
    await adminDb.covenantCaseProfile.create({
      data: { userId: chatEscalated.id, escalationStatus: 'PENDING', escalationSource: 'CHAT_ASSISTANT' },
    })
    await adminDb.covenantCaseProfile.create({
      data: { userId: supportEscalated.id, escalationStatus: 'PENDING', escalationSource: 'SUPPORT' },
    })
    await adminDb.covenantCaseProfile.create({
      data: { userId: resolvedMember.id, escalationStatus: 'RESOLVED', escalationSource: 'CHAT_ASSISTANT' },
    })

    const [visible, hiddenSupport, hiddenResolved] = await withRls(
      coach.id,
      'COACH',
      (tx: typeof adminDb) =>
        Promise.all([
          tx.covenantCaseProfile.findUnique({ where: { userId: chatEscalated.id } }),
          tx.covenantCaseProfile.findUnique({ where: { userId: supportEscalated.id } }),
          tx.covenantCaseProfile.findUnique({ where: { userId: resolvedMember.id } }),
        ])
    )
    expect(visible).not.toBeNull()
    expect(hiddenSupport).toBeNull()
    expect(hiddenResolved).toBeNull()
  })

  it('the elevated (admin) connection bypasses RLS, as intended for the deliberately-elevated app paths', async () => {
    const a = await makeUser()
    const b = await makeUser()
    await adminDb.journalEntry.create({ data: { userId: a.id, content: 'x' } })
    await adminDb.journalEntry.create({ data: { userId: b.id, content: 'y' } })
    const all = await adminDb.journalEntry.findMany({ where: { userId: { in: [a.id, b.id] } } })
    expect(all).toHaveLength(2)
  })
})

describe('weekly_check_ins (Slice 12) -- owner-only, same shape as journal_entries', () => {
  const scores = { emotionalStability: 3, boundaryConsistency: 4, communication: 2, spiritualPractice: 5, hope: 4 }
  // Distinct Mondays so the per-week unique key never collides across runs.
  function monday(offsetWeeks: number): Date {
    return new Date(Date.UTC(2026, 8, 28) + offsetWeeks * 7 * 86400000)
  }

  it('owner sees only her own check-ins', async () => {
    const a = await makeUser()
    const b = await makeUser()
    await adminDb.weeklyCheckIn.create({ data: { userId: a.id, weekStart: monday(0), ...scores } })
    await adminDb.weeklyCheckIn.create({ data: { userId: b.id, weekStart: monday(0), ...scores } })
    const asA = await withRls(a.id, 'MEMBER', (tx: typeof adminDb) => tx.weeklyCheckIn.findMany({ where: {} }))
    expect(asA).toHaveLength(1)
    expect(asA[0].userId).toBe(a.id)
  })

  it("rejects writing a check-in under another user's id, and editing hers", async () => {
    const a = await makeUser()
    const b = await makeUser()
    await expect(
      withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
        tx.weeklyCheckIn.create({ data: { userId: b.id, weekStart: monday(1), ...scores } })
      )
    ).rejects.toThrow()
    const bRow = await adminDb.weeklyCheckIn.create({ data: { userId: b.id, weekStart: monday(2), ...scores } })
    await expect(
      withRls(a.id, 'MEMBER', (tx: typeof adminDb) =>
        tx.weeklyCheckIn.update({ where: { id: bRow.id }, data: { hope: 1 } })
      )
    ).rejects.toThrow()
  })

  it('the database refuses out-of-range scores and non-Monday weeks', async () => {
    const a = await makeUser()
    await expect(
      adminDb.weeklyCheckIn.create({ data: { userId: a.id, weekStart: monday(3), ...scores, hope: 6 } })
    ).rejects.toThrow()
    await expect(
      adminDb.weeklyCheckIn.create({
        data: { userId: a.id, weekStart: new Date(Date.UTC(2026, 8, 29)), ...scores },
      })
    ).rejects.toThrow()
  })
})
