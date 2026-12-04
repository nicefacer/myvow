/**
 * @jest-environment node
 */

/**
 * Who may reach a knowledge library.
 *
 * The isolation promise is that a library is never pooled with anyone else's.
 * Task 1 made ownership unambiguous; this file checks the other half, that
 * belonging to one owner confers nothing anywhere else.
 *
 * The cases that matter are the refusals, so they are written as REGRESSION
 * tests: a member of church A in church B's library, a stranger in an
 * individual's library, an invitation nobody accepted, a membership that was
 * removed, and a deactivated owner. Each is a way access could leak if a
 * later refactor reached for a roster without checking status or owner.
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
const access = require('@/lib/knowledge/access')
const owner = require('@/lib/knowledge/owner')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(): Promise<string> {
  const row = await prisma.user.create({
    data: {
      email: `${suffix()}@example.test`,
      firstName: 'Test',
      lastName: 'Person',
    },
    select: { id: true },
  })
  return row.id
}

async function makeChurchOwner(isActive = true): Promise<{ churchId: string; ownerId: string }> {
  const church = await prisma.church.create({
    data: { name: `Church ${suffix()}`, slug: `ch-${suffix()}`, isActive },
    select: { id: true },
  })
  return { churchId: church.id, ownerId: await owner.ownerForChurch(church.id) }
}

async function makeInstitutionOwner(): Promise<{ institutionId: string; ownerId: string }> {
  const institution = await prisma.institution.create({
    data: { name: `Inst ${suffix()}`, slug: `in-${suffix()}`, institutionKind: 'SEMINARY' },
    select: { id: true },
  })
  return {
    institutionId: institution.id,
    ownerId: await owner.ownerForInstitution(institution.id),
  }
}

async function joinChurch(
  churchId: string,
  userId: string,
  role: 'MEMBER' | 'LEADER' | 'ADMIN',
  status: 'INVITED' | 'ACTIVE' | 'REMOVED' = 'ACTIVE'
) {
  await prisma.churchMembership.create({ data: { churchId, userId, role, status } })
}

async function joinInstitution(
  institutionId: string,
  userId: string,
  role: 'ADMIN' | 'CONTRIBUTOR' | 'READER',
  status: 'INVITED' | 'ACTIVE' | 'REMOVED' = 'ACTIVE'
) {
  await prisma.institutionMembership.create({ data: { institutionId, userId, role, status } })
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('church libraries', () => {
  it('grants ADMIN to a church admin and READER to a member', async () => {
    const { churchId, ownerId } = await makeChurchOwner()
    const adminId = await makeUser()
    const memberId = await makeUser()
    await joinChurch(churchId, adminId, 'ADMIN')
    await joinChurch(churchId, memberId, 'MEMBER')

    expect(await access.libraryRole(ownerId, adminId)).toBe('ADMIN')
    expect(await access.libraryRole(ownerId, memberId)).toBe('READER')
  })

  // canAdminister() grants administration to ADMIN alone, and the sermon
  // upload route refuses anyone who is not an ACTIVE ADMIN. Mapping LEADER to
  // CONTRIBUTOR here would quietly let leaders publish their church's
  // teaching.
  it('REGRESSION: a church LEADER is a reader, not a contributor', async () => {
    const { churchId, ownerId } = await makeChurchOwner()
    const leaderId = await makeUser()
    await joinChurch(churchId, leaderId, 'LEADER')

    expect(await access.libraryRole(ownerId, leaderId)).toBe('READER')
    expect(access.roleAtLeast(await access.libraryRole(ownerId, leaderId), 'CONTRIBUTOR')).toBe(
      false
    )
  })

  it('REGRESSION: a member of church A has no role in church B', async () => {
    const a = await makeChurchOwner()
    const b = await makeChurchOwner()
    const userId = await makeUser()
    await joinChurch(a.churchId, userId, 'ADMIN')

    expect(await access.libraryRole(a.ownerId, userId)).toBe('ADMIN')
    expect(await access.libraryRole(b.ownerId, userId)).toBeNull()
  })

  it('REGRESSION: an unaccepted invitation confers nothing', async () => {
    const { churchId, ownerId } = await makeChurchOwner()
    const userId = await makeUser()
    await joinChurch(churchId, userId, 'ADMIN', 'INVITED')

    expect(await access.libraryRole(ownerId, userId)).toBeNull()
  })

  it('REGRESSION: a removed membership confers nothing', async () => {
    const { churchId, ownerId } = await makeChurchOwner()
    const userId = await makeUser()
    await joinChurch(churchId, userId, 'ADMIN', 'REMOVED')

    expect(await access.libraryRole(ownerId, userId)).toBeNull()
  })

  it('closes the library when the owner is deactivated, even for its admin', async () => {
    const { churchId, ownerId } = await makeChurchOwner(false)
    const adminId = await makeUser()
    await joinChurch(churchId, adminId, 'ADMIN')

    expect(await access.libraryRole(ownerId, adminId)).toBeNull()
  })
})

describe('institution libraries', () => {
  it('passes institution roles through unchanged', async () => {
    const { institutionId, ownerId } = await makeInstitutionOwner()
    const adminId = await makeUser()
    const contributorId = await makeUser()
    const readerId = await makeUser()
    await joinInstitution(institutionId, adminId, 'ADMIN')
    await joinInstitution(institutionId, contributorId, 'CONTRIBUTOR')
    await joinInstitution(institutionId, readerId, 'READER')

    expect(await access.libraryRole(ownerId, adminId)).toBe('ADMIN')
    expect(await access.libraryRole(ownerId, contributorId)).toBe('CONTRIBUTOR')
    expect(await access.libraryRole(ownerId, readerId)).toBe('READER')
  })

  it('REGRESSION: a church membership grants nothing in an institution', async () => {
    const church = await makeChurchOwner()
    const institution = await makeInstitutionOwner()
    const userId = await makeUser()
    await joinChurch(church.churchId, userId, 'ADMIN')

    expect(await access.libraryRole(institution.ownerId, userId)).toBeNull()
  })
})

describe('individual libraries', () => {
  it('grants ADMIN to the owning user', async () => {
    const userId = await makeUser()
    const ownerId = await owner.ownerForIndividual(userId)

    expect(await access.libraryRole(ownerId, userId)).toBe('ADMIN')
  })

  // There is no roster for an individual library and no code path that grants
  // a second person any role in it.
  it("REGRESSION: nobody else reaches an individual's library", async () => {
    const ownerUserId = await makeUser()
    const strangerId = await makeUser()
    const ownerId = await owner.ownerForIndividual(ownerUserId)

    expect(await access.libraryRole(ownerId, strangerId)).toBeNull()
  })

  it('REGRESSION: a church admin does not reach a member individual library', async () => {
    const { churchId, ownerId: churchOwnerId } = await makeChurchOwner()
    const adminId = await makeUser()
    const memberId = await makeUser()
    await joinChurch(churchId, adminId, 'ADMIN')
    await joinChurch(churchId, memberId, 'MEMBER')
    const personalOwnerId = await owner.ownerForIndividual(memberId)

    expect(await access.libraryRole(churchOwnerId, adminId)).toBe('ADMIN')
    expect(await access.libraryRole(personalOwnerId, adminId)).toBeNull()
  })
})

describe('guards', () => {
  it('returns null for an unknown owner or a blank user', async () => {
    const userId = await makeUser()
    expect(await access.libraryRole('11111111-0000-4000-8000-00000000dead', userId)).toBeNull()
    const { ownerId } = await makeChurchOwner()
    expect(await access.libraryRole(ownerId, '')).toBeNull()
  })

  it('roleAtLeast ranks reader below contributor below admin', () => {
    expect(access.roleAtLeast('ADMIN', 'CONTRIBUTOR')).toBe(true)
    expect(access.roleAtLeast('CONTRIBUTOR', 'READER')).toBe(true)
    expect(access.roleAtLeast('READER', 'CONTRIBUTOR')).toBe(false)
    expect(access.roleAtLeast(null, 'READER')).toBe(false)
  })

  it('requireLibraryRole returns the held role, or throws without naming it', async () => {
    const { churchId, ownerId } = await makeChurchOwner()
    const adminId = await makeUser()
    const memberId = await makeUser()
    await joinChurch(churchId, adminId, 'ADMIN')
    await joinChurch(churchId, memberId, 'MEMBER')

    expect(await access.requireLibraryRole(ownerId, adminId, 'ADMIN')).toBe('ADMIN')
    await expect(access.requireLibraryRole(ownerId, memberId, 'ADMIN')).rejects.toThrow(
      /do not have access/
    )
  })
})
