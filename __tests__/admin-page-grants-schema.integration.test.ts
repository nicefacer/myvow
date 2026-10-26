/**
 * @jest-environment node
 */

/**
 * The storage under assignable admin pages: who holds which page, and the
 * record of every grant and revocation.
 *
 * Revoking a page deletes the admin_page_grants row, so nothing on that table
 * can say a revocation ever happened. admin_page_grant_events is the only
 * trace, which makes it worth nothing unless the people it records cannot
 * rewrite it -- and the people able to reach it with a database session are the
 * admins who made the grants. Application code is no defence against that, so
 * the guarantee is a trigger, and a trigger can only be proved against a real
 * database. A row-level trigger never fires on an empty table, so each refusal
 * below inserts the row it then tries to change.
 *
 * Every rejection is matched against the message that should have produced it,
 * so a broken fixture cannot keep a test green by failing for some unrelated
 * reason.
 *
 * Nothing is torn down. The event rows cannot be deleted -- that is the
 * guarantee under test -- and they hold Restrict foreign keys on both users, so
 * removing those would fail too. Fixtures are keyed on Date.now() so reruns
 * accumulate rows rather than colliding on the unique email index.
 *
 * DATABASE_URL is repointed at myvow_test before PrismaClient is constructed,
 * because it reads the variable once at construction.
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

const { PrismaClient } = require('@prisma/client')

const prisma = new PrismaClient()

const RUN = Date.now()

let adminId: string
let holderId: string

async function createUser(label: string, role: 'ADMIN' | 'STAFF'): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `admin-page-grants-${label}-${RUN}@test.invalid`,
      firstName: 'Fixture',
      lastName: label,
      role,
    },
    select: { id: true },
  })
  return user.id
}

function grantEvent(overrides: Record<string, unknown> = {}) {
  return {
    action: 'GRANTED',
    userId: holderId,
    pageKey: 'events',
    actorId: adminId,
    ...overrides,
  }
}

beforeAll(async () => {
  adminId = await createUser('admin', 'ADMIN')
  holderId = await createUser('holder', 'STAFF')
})

afterAll(async () => {
  // Deliberately no cleanup -- see the file header.
  await prisma.$disconnect()
})

describe('admin_page_grant_events append-only trigger', () => {
  it('admits an insert', async () => {
    const event = await prisma.adminPageGrantEvent.create({ data: grantEvent() })

    expect(event.action).toBe('GRANTED')
    expect(event.userId).toBe(holderId)
    expect(event.actorId).toBe(adminId)
  })

  it('rejects an UPDATE on admin_page_grant_events', async () => {
    const event = await prisma.adminPageGrantEvent.create({ data: grantEvent() })

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE admin_page_grant_events SET "pageKey" = 'x' WHERE id = '${event.id}'::uuid`
      )
    ).rejects.toThrow(/append-only \(attempted UPDATE\)/)
  })

  // The edit that matters most: turning a REVOKED row into a GRANTED one, or
  // the reverse, rewrites who held a page and when.
  it('refuses to flip a recorded revocation into a grant', async () => {
    const event = await prisma.adminPageGrantEvent.create({
      data: grantEvent({ action: 'REVOKED' }),
    })

    await expect(
      prisma.adminPageGrantEvent.update({
        where: { id: event.id },
        data: { action: 'GRANTED' },
      })
    ).rejects.toThrow(/append-only \(attempted UPDATE\)/)
  })

  it('rejects a DELETE on admin_page_grant_events', async () => {
    const event = await prisma.adminPageGrantEvent.create({ data: grantEvent() })

    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM admin_page_grant_events WHERE id = '${event.id}'::uuid`
      )
    ).rejects.toThrow(/append-only \(attempted DELETE\)/)
  })

  // Restrict is what stops a user's deletion from reaching around the trigger:
  // a cascade would delete event rows through the foreign key.
  it('refuses to delete a user the log names as the subject of a change', async () => {
    const subject = await createUser('subject', 'STAFF')
    await prisma.adminPageGrantEvent.create({ data: grantEvent({ userId: subject }) })

    await expect(prisma.user.delete({ where: { id: subject } })).rejects.toMatchObject({
      code: 'P2003',
    })
  })

  it('refuses to delete an admin the log names as the actor', async () => {
    const actor = await createUser('actor', 'ADMIN')
    await prisma.adminPageGrantEvent.create({ data: grantEvent({ actorId: actor }) })

    await expect(prisma.user.delete({ where: { id: actor } })).rejects.toMatchObject({
      code: 'P2003',
    })
  })
})

describe('admin_page_grants', () => {
  it('refuses two grants of the same page to the same user', async () => {
    const holder = await createUser('twice', 'STAFF')
    const grant = { userId: holder, pageKey: 'events', grantedById: adminId }

    await prisma.adminPageGrant.create({ data: grant })

    await expect(prisma.adminPageGrant.create({ data: grant })).rejects.toMatchObject({
      code: 'P2002',
    })
  })

  it('admits a different page for the same user and the same page for a different user', async () => {
    const holder = await createUser('pair', 'STAFF')
    await prisma.adminPageGrant.create({
      data: { userId: holder, pageKey: 'events', grantedById: adminId },
    })

    await expect(
      prisma.adminPageGrant.create({
        data: { userId: holder, pageKey: 'media', grantedById: adminId },
      })
    ).resolves.toBeDefined()
    await expect(
      prisma.adminPageGrant.create({
        data: { userId: holderId, pageKey: 'events', grantedById: adminId },
      })
    ).resolves.toBeDefined()
  })

  // Revocation is a deleted row, so deleting one has to work -- the opposite of
  // the event table.
  it('lets a grant be deleted, which is how a page is revoked', async () => {
    const holder = await createUser('revoked', 'STAFF')
    const grant = await prisma.adminPageGrant.create({
      data: { userId: holder, pageKey: 'events', grantedById: adminId },
    })

    await expect(prisma.adminPageGrant.delete({ where: { id: grant.id } })).resolves.toBeDefined()
  })

  it('drops the grants a user holds when that user is deleted', async () => {
    const holder = await createUser('leaver', 'STAFF')
    await prisma.adminPageGrant.create({
      data: { userId: holder, pageKey: 'events', grantedById: adminId },
    })

    await prisma.user.delete({ where: { id: holder } })

    await expect(prisma.adminPageGrant.count({ where: { userId: holder } })).resolves.toBe(0)
  })

  it('refuses to delete an admin who still has grants standing under their name', async () => {
    const issuer = await createUser('issuer', 'ADMIN')
    await prisma.adminPageGrant.create({
      data: { userId: holderId, pageKey: 'media', grantedById: issuer },
    })

    await expect(prisma.user.delete({ where: { id: issuer } })).rejects.toMatchObject({
      code: 'P2003',
    })
  })
})

export {}
