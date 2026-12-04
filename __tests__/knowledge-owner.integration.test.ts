/**
 * @jest-environment node
 */

/**
 * The single-subject rule as the database enforces it, and lazy owner creation.
 *
 * assertSingleSubject (knowledge-owner.test.ts) is the friendly guard. This
 * file tests the one that cannot be bypassed: the knowledge_owners_one_subject
 * CHECK constraint, written in raw SQL and therefore invisible to
 * schema.prisma and to `prisma migrate diff`. Nothing regenerates it, so
 * nothing but a test proves it is still there.
 *
 * Every retrieval filter in this subsystem will trust the row this constraint
 * protects, so each refusal below is asserted through raw SQL -- going around
 * the Prisma client the way a migration, a psql session or a future raw query
 * would.
 *
 * Runs against myvow_test, following sermon-search.integration.test.ts.
 */
// Makes this file a module. Without a top-level import or export it is a
// script, and its TEST_DB / testDatabaseUrl / PrismaClient declarations
// share a global scope with every other script-shaped test file.
export {}

const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const owner = require('@/lib/knowledge/owner')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeChurch(name: string, isActive = true): Promise<string> {
  const row = await prisma.church.create({
    data: { name, slug: `ch-${suffix()}`, isActive },
    select: { id: true },
  })
  return row.id
}

async function makeInstitution(name: string): Promise<string> {
  const row = await prisma.institution.create({
    data: { name, slug: `in-${suffix()}`, institutionKind: 'SEMINARY' },
    select: { id: true },
  })
  return row.id
}

async function makeUser(firstName: string, lastName: string): Promise<string> {
  const row = await prisma.user.create({
    data: {
      email: `${suffix()}@example.test`,
      firstName,
      lastName,
    },
    select: { id: true },
  })
  return row.id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('knowledge_owners_one_subject', () => {
  it('REGRESSION: the database refuses an owner carrying two subjects', async () => {
    const churchId = await makeChurch('Two Subjects Church')
    const userId = await makeUser('Two', 'Subjects')

    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "knowledge_owners" (id, kind, "churchId", "userId", "displayName", "updatedAt")
         VALUES (gen_random_uuid(), 'CHURCH', $1::uuid, $2, 'two subjects', now())`,
        churchId,
        userId
      )
    ).rejects.toThrow(/knowledge_owners_one_subject/)
  })

  it('refuses a subject that disagrees with its kind', async () => {
    const churchId = await makeChurch('Mismatched Church')

    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "knowledge_owners" (id, kind, "churchId", "displayName", "updatedAt")
         VALUES (gen_random_uuid(), 'INDIVIDUAL', $1::uuid, 'mismatched', now())`,
        churchId
      )
    ).rejects.toThrow(/knowledge_owners_one_subject/)
  })

  it('refuses an owner with no subject at all', async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "knowledge_owners" (id, kind, "displayName", "updatedAt")
         VALUES (gen_random_uuid(), 'INDIVIDUAL', 'no subject', now())`
      )
    ).rejects.toThrow(/knowledge_owners_one_subject/)
  })
})

describe('one library per subject', () => {
  it('refuses a second library for the same church', async () => {
    const churchId = await makeChurch('Only One Library')
    await owner.ownerForChurch(churchId)

    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "knowledge_owners" (id, kind, "churchId", "displayName", "updatedAt")
         VALUES (gen_random_uuid(), 'CHURCH', $1::uuid, 'duplicate', now())`,
        churchId
      )
      // Prisma reports the offending key rather than the index name, so the
      // assertion matches what Postgres actually said.
    ).rejects.toThrow(/\("churchId"\)=.* already exists/)
  })
})

describe('lazy owner creation', () => {
  it('creates a church owner once and returns the same id afterwards', async () => {
    const churchId = await makeChurch('Grace Church')

    const first = await owner.ownerForChurch(churchId)
    const second = await owner.ownerForChurch(churchId)

    expect(first).toBe(second)
    const rows = await prisma.knowledgeOwner.findMany({ where: { churchId } })
    expect(rows).toHaveLength(1)
    expect(rows[0].kind).toBe('CHURCH')
    expect(rows[0].displayName).toBe('Grace Church')
  })

  // An inactive church still owns its material. Deactivation closes access
  // (access.ts), it does not orphan the library.
  it('gives an inactive church an owner that mirrors its state', async () => {
    const churchId = await makeChurch('Dormant Parish', false)
    const ownerId = await owner.ownerForChurch(churchId)

    const row = await prisma.knowledgeOwner.findUnique({ where: { id: ownerId } })
    expect(row.isActive).toBe(false)
  })

  it('creates an institution owner', async () => {
    const institutionId = await makeInstitution('Westfield Seminary')
    const ownerId = await owner.ownerForInstitution(institutionId)

    const row = await prisma.knowledgeOwner.findUnique({ where: { id: ownerId } })
    expect(row.kind).toBe('INSTITUTION')
    expect(row.displayName).toBe('Westfield Seminary')
  })

  it("creates an individual owner labelled with the person's name", async () => {
    const userId = await makeUser('Ada', 'Lovelace')
    const ownerId = await owner.ownerForIndividual(userId)

    const row = await prisma.knowledgeOwner.findUnique({ where: { id: ownerId } })
    expect(row.kind).toBe('INDIVIDUAL')
    expect(row.displayName).toBe('Ada Lovelace')
  })

  it('refuses to create an owner for a subject that does not exist', async () => {
    await expect(owner.ownerForChurch('11111111-0000-4000-8000-00000000dead')).rejects.toThrow(
      /No such church/
    )
  })

  // Two simultaneous first uploads by the same person race to create the row.
  // The loser must read the winner's row, not throw.
  it('REGRESSION: concurrent first use yields one owner, not an error', async () => {
    const userId = await makeUser('Race', 'Condition')

    const ids = await Promise.all([
      owner.ownerForIndividual(userId),
      owner.ownerForIndividual(userId),
      owner.ownerForIndividual(userId),
    ])

    expect(new Set(ids).size).toBe(1)
    const rows = await prisma.knowledgeOwner.findMany({ where: { userId } })
    expect(rows).toHaveLength(1)
  })
})

describe('cascade', () => {
  it('a deleted church takes its library ownership with it', async () => {
    const churchId = await makeChurch('Closing Church')
    const ownerId = await owner.ownerForChurch(churchId)

    await prisma.church.delete({ where: { id: churchId } })

    expect(await prisma.knowledgeOwner.findUnique({ where: { id: ownerId } })).toBeNull()
  })
})
