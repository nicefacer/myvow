/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

// Slice 8: exercises withRls() (src/lib/rls.ts) end to end against the real
// restricted `myvow_app` role -- NOT the dev/test superuser fallback, which
// would bypass RLS entirely and make every assertion below pass vacuously
// regardless of whether the policies are actually correct. Setting
// RUNTIME_DB_PASSWORD to the Phase-1 migration's dev-only placeholder
// password is exactly what that migration's own comment recommends for
// exercising real RLS enforcement locally (see prisma/migrations/
// 20260925120000_postgres_rls_phase1 and src/lib/rls.ts runtimeDatabaseUrl).
const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()
process.env.RUNTIME_DB_PASSWORD =
  process.env.RUNTIME_DB_PASSWORD || 'change_me_myvow_app_rls_dev_only'

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { withRls } = require('@/lib/rls')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniqueSuffix() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function makeUser(role = 'MEMBER') {
  const suffix = uniqueSuffix()
  return prisma.user.create({
    data: { email: `rls-${suffix}@test.invalid`, firstName: 'RLS', lastName: 'Test', role },
    select: { id: true },
  })
}

beforeAll(async () => {
  const rows: Array<{ current_database: string }> = await prisma.$queryRawUnsafe(
    'SELECT current_database()'
  )
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, expected ${TEST_DB}`)
  }
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('Slice 8 RLS -- request.jwt.claims, non-superuser myvow_app role', () => {
  test("a member cannot read another member's journal entry; owner can; unauthenticated cannot", async () => {
    const a = await makeUser()
    const b = await makeUser()
    const entry = await prisma.journalEntry.create({
      data: { userId: a.id, content: 'private' },
      select: { id: true },
    })

    const seenByB = await withRls(b.id, 'MEMBER', (tx: any) =>
      tx.journalEntry.findUnique({ where: { id: entry.id } })
    )
    expect(seenByB).toBeNull()

    const seenByA = await withRls(a.id, 'MEMBER', (tx: any) =>
      tx.journalEntry.findUnique({ where: { id: entry.id } })
    )
    expect(seenByA?.id).toBe(entry.id)

    const seenUnauthenticated = await withRls(null, null, (tx: any) =>
      tx.journalEntry.findUnique({ where: { id: entry.id } })
    )
    expect(seenUnauthenticated).toBeNull()
  })

  test('an APPROVED testimonial is publicly readable to another member; a PENDING one is not', async () => {
    const author = await makeUser()
    const reader = await makeUser()
    const approved = await prisma.testimonial.create({
      data: { userId: author.id, authorDisplayName: 'A', body: 'x', status: 'APPROVED' },
      select: { id: true },
    })
    const pending = await prisma.testimonial.create({
      data: { userId: author.id, authorDisplayName: 'A', body: 'x', status: 'PENDING' },
      select: { id: true },
    })

    const seen = await withRls(reader.id, 'MEMBER', (tx: any) =>
      tx.testimonial.findMany({ where: { id: { in: [approved.id, pending.id] } } })
    )
    expect(seen.map((t: { id: string }) => t.id)).toEqual([approved.id])
  })

  test('staff can read any support ticket; another member cannot', async () => {
    const owner = await makeUser()
    const other = await makeUser()
    const staff = await makeUser('STAFF')
    const ticket = await prisma.supportTicket.create({
      data: { userId: owner.id, subject: 's', body: 'b' },
      select: { id: true },
    })

    const seenByOther = await withRls(other.id, 'MEMBER', (tx: any) =>
      tx.supportTicket.findUnique({ where: { id: ticket.id } })
    )
    expect(seenByOther).toBeNull()

    const seenByOwner = await withRls(owner.id, 'MEMBER', (tx: any) =>
      tx.supportTicket.findUnique({ where: { id: ticket.id } })
    )
    expect(seenByOwner?.id).toBe(ticket.id)

    const seenByStaff = await withRls(staff.id, 'STAFF', (tx: any) =>
      tx.supportTicket.findUnique({ where: { id: ticket.id } })
    )
    expect(seenByStaff?.id).toBe(ticket.id)
  })

  test('a pay-for-a-friend order is visible to both the recipient and the payer, nobody else', async () => {
    const recipient = await makeUser()
    const payer = await makeUser()
    const stranger = await makeUser()
    const order = await prisma.order.create({
      data: {
        orderNumber: `RLS-${uniqueSuffix()}`,
        userId: recipient.id,
        paidByUserId: payer.id,
        subtotal: 10,
        tax: 0,
        shipping: 0,
        total: 10,
        shippingAddress: 'x',
        billingAddress: 'x',
      },
      select: { id: true },
    })

    const seenByRecipient = await withRls(recipient.id, 'MEMBER', (tx: any) =>
      tx.order.findUnique({ where: { id: order.id } })
    )
    expect(seenByRecipient?.id).toBe(order.id)

    const seenByPayer = await withRls(payer.id, 'MEMBER', (tx: any) =>
      tx.order.findUnique({ where: { id: order.id } })
    )
    expect(seenByPayer?.id).toBe(order.id)

    const seenByStranger = await withRls(stranger.id, 'MEMBER', (tx: any) =>
      tx.order.findUnique({ where: { id: order.id } })
    )
    expect(seenByStranger).toBeNull()
  })
})
