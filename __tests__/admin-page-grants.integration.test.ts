/**
 * @jest-environment node
 */

/**
 * Reading and changing who holds an admin page, against a real Postgres.
 *
 * Revoking a page deletes its admin_page_grants row, so the event row is the
 * only record a revocation ever happened. What has to hold is therefore not
 * "an event is written" but "an event is written if and only if the grant
 * changed". A mock cannot show that, and neither can a happy-path run: the
 * atomicity tests below make the event insert fail for one user and check that
 * the grant change did not survive it, in both directions.
 *
 * Nothing is torn down, for the reason admin-page-grants-schema.integration
 * gives: event rows cannot be deleted, and they hold Restrict keys on both
 * users. Every test makes its own holder so none depends on another's rows.
 */

const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

const { prisma } = require('@/lib/prisma')
const { grantedPageKeys, setGrantedPages, GrantsError } = require('@/lib/admin-pages/grants')

const RUN = Date.now()

let sequence = 0
let admin: { id: string }
let staff: { id: string }

async function createUser(label: string, role: 'ADMIN' | 'STAFF'): Promise<{ id: string }> {
  sequence += 1
  return prisma.user.create({
    data: {
      email: `admin-page-grants-lib-${label}-${RUN}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: label,
      role,
    },
    select: { id: true },
  })
}

function eventsFor(userId: string) {
  return prisma.adminPageGrantEvent.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  admin = await createUser('admin', 'ADMIN')
})

beforeEach(async () => {
  staff = await createUser('staff', 'STAFF')
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('setGrantedPages', () => {
  it('writes a GRANTED event in the same transaction as the grant', async () => {
    const r = await setGrantedPages({
      userId: staff.id,
      pageKeys: ['chatrestore-cases'],
      actorId: admin.id,
    })
    expect(r.granted).toEqual(['chatrestore-cases'])
    expect(r.revoked).toEqual([])
    expect(await grantedPageKeys(staff.id)).toEqual(['chatrestore-cases'])

    const events = await eventsFor(staff.id)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      action: 'GRANTED',
      pageKey: 'chatrestore-cases',
      actorId: admin.id,
    })
  })

  it('records the administrator as the one who handed the page over', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })

    const grant = await prisma.adminPageGrant.findFirst({ where: { userId: staff.id } })
    expect(grant).toMatchObject({ pageKey: 'events', grantedById: admin.id })
  })

  it('leaves a REVOKED event behind when a grant is taken away', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['chatrestore-cases'], actorId: admin.id })
    const r = await setGrantedPages({ userId: staff.id, pageKeys: [], actorId: admin.id })

    expect(r.revoked).toEqual(['chatrestore-cases'])
    expect(r.granted).toEqual([])
    expect(await grantedPageKeys(staff.id)).toEqual([])
    expect(
      await prisma.adminPageGrantEvent.count({ where: { userId: staff.id, action: 'REVOKED' } })
    ).toBe(1)
  })

  it('grants and revokes in one call, touching only what differs', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events', 'reports'], actorId: admin.id })
    const r = await setGrantedPages({
      userId: staff.id,
      pageKeys: ['reports', 'beneficiaries'],
      actorId: admin.id,
    })

    expect(r.granted).toEqual(['beneficiaries'])
    expect(r.revoked).toEqual(['events'])
    expect(await grantedPageKeys(staff.id)).toEqual(['beneficiaries', 'reports'])

    const events: { action: string; pageKey: string }[] = await eventsFor(staff.id)
    expect(events.map((e) => `${e.action}:${e.pageKey}`).sort()).toEqual([
      'GRANTED:beneficiaries',
      'GRANTED:events',
      'GRANTED:reports',
      'REVOKED:events',
    ])
  })

  it('writes nothing when the set is unchanged', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['chatrestore-cases'], actorId: admin.id })
    const r = await setGrantedPages({
      userId: staff.id,
      pageKeys: ['chatrestore-cases'],
      actorId: admin.id,
    })

    expect(r).toEqual({ granted: [], revoked: [] })
    expect(await eventsFor(staff.id)).toHaveLength(1)
  })

  it('treats a page named twice as named once', async () => {
    const r = await setGrantedPages({
      userId: staff.id,
      pageKeys: ['events', 'events'],
      actorId: admin.id,
    })

    expect(r.granted).toEqual(['events'])
    expect(await eventsFor(staff.id)).toHaveLength(1)
  })

  it("does not touch another person's grants", async () => {
    const other = await createUser('other', 'STAFF')
    await setGrantedPages({ userId: other.id, pageKeys: ['events'], actorId: admin.id })

    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
    await setGrantedPages({ userId: staff.id, pageKeys: [], actorId: admin.id })

    expect(await grantedPageKeys(other.id)).toEqual(['events'])
  })

  describe('expectedHeld', () => {
    // The caller decided what to allow from one read of what the person holds;
    // this function reads again to work out what changes. If those two reads
    // differ, the decision was about a different set from the one being written.
    it('writes when the person holds exactly what the caller expected', async () => {
      await setGrantedPages({ userId: staff.id, pageKeys: ['reports', 'events'], actorId: admin.id })

      const r = await setGrantedPages({
        userId: staff.id,
        pageKeys: ['payroll'],
        actorId: admin.id,
        expectedHeld: ['reports', 'events'],
      })
      expect(r).toEqual({ granted: ['payroll'], revoked: ['events', 'reports'] })
    })

    it('refuses, and writes nothing, when the person holds something else', async () => {
      await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
      const eventsBefore = (await eventsFor(staff.id)).length

      // The caller saw nothing held, as if the grant had been revoked between
      // its read and this call: payroll would be created without anyone having
      // approved it against the held set that is really there.
      const attempt = setGrantedPages({
        userId: staff.id,
        pageKeys: ['payroll', 'events'],
        actorId: admin.id,
        expectedHeld: [],
      })
      await expect(attempt).rejects.toBeInstanceOf(GrantsError)
      await expect(attempt).rejects.toMatchObject({ code: 'HELD_SET_CHANGED' })

      expect(await grantedPageKeys(staff.id)).toEqual(['events'])
      expect(await eventsFor(staff.id)).toHaveLength(eventsBefore)
    })

    it('refuses when the person gained a grant the caller did not see', async () => {
      await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })

      await expect(
        setGrantedPages({
          userId: staff.id,
          pageKeys: [],
          actorId: admin.id,
          expectedHeld: ['events', 'reports'],
        })
      ).rejects.toMatchObject({ code: 'HELD_SET_CHANGED' })
      expect(await grantedPageKeys(staff.id)).toEqual(['events'])
    })
  })

  describe('a page key that is not in the registry', () => {
    it('is refused', async () => {
      await expect(
        setGrantedPages({ userId: staff.id, pageKeys: ['users'], actorId: admin.id })
      ).rejects.toThrow(/not assignable/i)
    })

    // Callers match on the code, not on the sentence, so rewording the message
    // cannot turn a caller's mistake into a server fault.
    it('is identified by a code, not by its wording', async () => {
      await expect(
        setGrantedPages({ userId: staff.id, pageKeys: ['users'], actorId: admin.id })
      ).rejects.toMatchObject({ name: 'GrantsError', code: 'NOT_ASSIGNABLE' })
    })

    // Rejected before the transaction opens, so a valid key beside a bad one is
    // not granted either: the caller asked for a set and gets all of it or none.
    it('stops the valid keys beside it being granted', async () => {
      await expect(
        setGrantedPages({ userId: staff.id, pageKeys: ['events', 'users'], actorId: admin.id })
      ).rejects.toThrow(/not assignable/i)

      expect(await grantedPageKeys(staff.id)).toEqual([])
      expect(await eventsFor(staff.id)).toHaveLength(0)
    })

    it('does not revoke what the person already holds', async () => {
      await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })

      await expect(
        setGrantedPages({ userId: staff.id, pageKeys: ['users'], actorId: admin.id })
      ).rejects.toThrow(/not assignable/i)

      expect(await grantedPageKeys(staff.id)).toEqual(['events'])
      expect(await eventsFor(staff.id)).toHaveLength(1)
    })
  })
})

/**
 * The reason the writes are one transaction. An event insert that fails is
 * injected for one user only (the trigger is scoped by userId, so concurrent
 * suites are untouched), and the grant change beside it has to go with it.
 */
describe('a change whose event cannot be recorded', () => {
  async function failEventInsertsFor(userId: string) {
    // The id is spliced into DDL, so it is checked rather than trusted.
    if (!/^[a-z0-9]+$/i.test(userId)) throw new Error(`unexpected user id ${userId}`)
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION test_injected_grant_event_failure() RETURNS TRIGGER AS $fn$
      BEGIN
        RAISE EXCEPTION 'injected grant event failure';
      END;
      $fn$ LANGUAGE plpgsql`)
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER test_injected_grant_event_failure_${userId}
        BEFORE INSERT ON "admin_page_grant_events"
        FOR EACH ROW WHEN (NEW."userId" = '${userId}')
        EXECUTE FUNCTION test_injected_grant_event_failure()`)
  }

  async function restoreEventInserts(userId: string) {
    await prisma.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS test_injected_grant_event_failure_${userId} ON "admin_page_grant_events"`
    )
  }

  it('does not leave the grant standing without its record', async () => {
    await failEventInsertsFor(staff.id)
    try {
      await expect(
        setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
      ).rejects.toThrow(/injected grant event failure/)
    } finally {
      await restoreEventInserts(staff.id)
    }

    expect(await grantedPageKeys(staff.id)).toEqual([])
    expect(await eventsFor(staff.id)).toHaveLength(0)
  })

  // The case the event table exists for: a revocation that vanishes without a
  // trace because the delete committed and the event did not.
  it('does not revoke a page without recording the revocation', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })

    await failEventInsertsFor(staff.id)
    try {
      await expect(
        setGrantedPages({ userId: staff.id, pageKeys: [], actorId: admin.id })
      ).rejects.toThrow(/injected grant event failure/)
    } finally {
      await restoreEventInserts(staff.id)
    }

    expect(await grantedPageKeys(staff.id)).toEqual(['events'])
    expect(await eventsFor(staff.id)).toHaveLength(1)
  })
})

describe('grantedPageKeys', () => {
  it('is empty for someone who holds nothing', async () => {
    expect(await grantedPageKeys(staff.id)).toEqual([])
  })

  it('lists the pages one person holds, in a stable order', async () => {
    await setGrantedPages({
      userId: staff.id,
      pageKeys: ['reports', 'events', 'beneficiaries'],
      actorId: admin.id,
    })

    expect(await grantedPageKeys(staff.id)).toEqual(['beneficiaries', 'events', 'reports'])
  })
})

export {}
