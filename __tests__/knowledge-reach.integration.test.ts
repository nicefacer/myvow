/**
 * @jest-environment node
 */

/**
 * Which contributed libraries a member's assistant may draw on.
 *
 * This is the product decision, so these are the tests that hold it. The rule:
 *
 *     reach = (the church's fellowship, unless explicitly switched off)
 *           U (every fellowship the member explicitly switched on)
 *
 * Three properties matter more than the arithmetic:
 *
 *   1. A member with no church is NOT excluded. Keying reach to the church
 *      alone would leave every individual and every ChatRestore app user with
 *      no retrieval at all, which is the gap the corpus exists to close.
 *   2. Turning a second library on does NOT take the congregation's away. A
 *      surprising subtraction would be the worst kind of bug here: silent, and
 *      about whose teaching somebody is shown.
 *   3. Turning the congregation's library OFF sticks. If the off state were a
 *      deleted row, the default would hand it straight back.
 *
 * Runs against myvow_test.
 */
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
const { reachFor, libraryChoicesFor, setLibraryChoice } = require('@/lib/knowledge/reach')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

let fellowshipA: string
let fellowshipB: string

async function makeDenomination(label: string): Promise<string> {
  const row = await prisma.denomination.create({
    data: { name: `${label} ${RUN}`, slug: `${label.toLowerCase()}-${RUN}` },
    select: { id: true },
  })
  return row.id
}

/** A member, returned as their pseudonymous subject token. */
async function makeMember(label: string): Promise<{ userId: string; subjectId: string }> {
  const user = await prisma.user.create({
    data: {
      email: `${label}-${RUN}@example.test`,
      firstName: 'Test',
      lastName: label,
      password: 'x',
    },
    select: { id: true, subjectId: true },
  })
  return { userId: user.id, subjectId: user.subjectId }
}

/** Puts a member in a church, optionally one that belongs to a fellowship. */
async function joinChurch(
  userId: string,
  denominationId: string | null,
  status: 'ACTIVE' | 'INVITED' = 'ACTIVE'
): Promise<string> {
  const suffix = Math.random().toString(36).slice(2, 8)
  const church = await prisma.church.create({
    data: {
      name: `Church ${RUN}-${suffix}`,
      slug: `church-${RUN}-${suffix}`,
      denominationId,
    },
    select: { id: true },
  })
  await prisma.churchMembership.create({
    data: { churchId: church.id, userId, status },
  })
  return church.id
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }
  fellowshipA = await makeDenomination('FellowshipA')
  fellowshipB = await makeDenomination('FellowshipB')
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('the default', () => {
  it("is the fellowship of the member's own congregation", async () => {
    const member = await makeMember('churched')
    await joinChurch(member.userId, fellowshipA)

    const reach = await reachFor(member.subjectId)
    expect(reach.map((r: { denominationId: string }) => r.denominationId)).toEqual([fellowshipA])
    // And it says WHY it is in reach, which the settings screen needs.
    expect(reach[0].viaChurch).toBe(true)
  })

  it('is nothing for a member with no church and no choices', async () => {
    const member = await makeMember('unchurched')
    expect(await reachFor(member.subjectId)).toEqual([])
  })

  it('is nothing when their church belongs to no fellowship', async () => {
    const member = await makeMember('nofellowship')
    await joinChurch(member.userId, null)
    expect(await reachFor(member.subjectId)).toEqual([])
  })

  // An invitation nobody accepted confers nothing, here as everywhere else.
  it('REGRESSION: an unaccepted church invitation grants no library', async () => {
    const member = await makeMember('invited')
    await joinChurch(member.userId, fellowshipA, 'INVITED')
    expect(await reachFor(member.subjectId)).toEqual([])
  })

  it('REGRESSION: no subject means no reach, rather than everything', async () => {
    expect(await reachFor(null)).toEqual([])
  })
})

describe('the member choosing', () => {
  // Property 1: the whole reason reach is a choice and not a church lookup.
  it('REGRESSION: a member with no church can turn a library on', async () => {
    const member = await makeMember('chooser')
    await setLibraryChoice({
      subjectId: member.subjectId,
      denominationId: fellowshipB,
      enabled: true,
    })

    const reach = await reachFor(member.subjectId)
    expect(reach.map((r: { denominationId: string }) => r.denominationId)).toEqual([fellowshipB])
    expect(reach[0].viaChurch).toBe(false)
  })

  // Property 2: no surprising subtraction.
  it("REGRESSION: turning a second library on keeps the congregation's", async () => {
    const member = await makeMember('both')
    await joinChurch(member.userId, fellowshipA)
    await setLibraryChoice({
      subjectId: member.subjectId,
      denominationId: fellowshipB,
      enabled: true,
    })

    const reach = await reachFor(member.subjectId)
    expect(reach.map((r: { denominationId: string }) => r.denominationId).sort()).toEqual(
      [fellowshipA, fellowshipB].sort()
    )
  })

  // Property 3: off has to stick, which is why `enabled` is a column rather
  // than the row's presence being the signal.
  it("REGRESSION: turning the congregation's library off sticks", async () => {
    const member = await makeMember('optout')
    await joinChurch(member.userId, fellowshipA)
    expect(await reachFor(member.subjectId)).toHaveLength(1)

    await setLibraryChoice({
      subjectId: member.subjectId,
      denominationId: fellowshipA,
      enabled: false,
    })
    expect(await reachFor(member.subjectId)).toEqual([])

    // And is reversible.
    await setLibraryChoice({
      subjectId: member.subjectId,
      denominationId: fellowshipA,
      enabled: true,
    })
    expect(await reachFor(member.subjectId)).toHaveLength(1)
  })

  it('records one row per member per library, however often they change it', async () => {
    const member = await makeMember('repeat')
    for (const enabled of [true, false, true, false]) {
      await setLibraryChoice({ subjectId: member.subjectId, denominationId: fellowshipA, enabled })
    }
    const rows = await prisma.memberCorpusPreference.count({
      where: { subjectId: member.subjectId, denominationId: fellowshipA },
    })
    expect(rows).toBe(1)
  })

  it('refuses a library that does not exist, rather than storing a dangling choice', async () => {
    const member = await makeMember('bogus')
    const result = await setLibraryChoice({
      subjectId: member.subjectId,
      denominationId: '11111111-1111-4111-8111-111111111111',
      enabled: true,
    })
    expect(result.ok).toBe(false)
    expect(await reachFor(member.subjectId)).toEqual([])
  })
})

describe('a library switched off platform-side', () => {
  // A tenant paused by staff must leave every member's reach without anyone
  // editing a preference row.
  it('REGRESSION: drops out of reach even when the member chose it', async () => {
    const retired = await makeDenomination('Retired')
    const member = await makeMember('retired-lib')
    await setLibraryChoice({
      subjectId: member.subjectId,
      denominationId: retired,
      enabled: true,
    })
    expect(await reachFor(member.subjectId)).toHaveLength(1)

    await prisma.denomination.update({ where: { id: retired }, data: { isActive: false } })
    expect(await reachFor(member.subjectId)).toEqual([])
  })
})

describe('libraryChoicesFor', () => {
  // The settings screen has to tell three states apart: on because of your
  // congregation, on because you asked, and off. A member whose library went
  // away when they left a church needs to see why.
  it('distinguishes on-by-default, on-by-choice and off', async () => {
    const member = await makeMember('threestate')
    await joinChurch(member.userId, fellowshipA)

    const before = await libraryChoicesFor(member.subjectId)
    const a = before.find((l: { denominationId: string }) => l.denominationId === fellowshipA)
    const b = before.find((l: { denominationId: string }) => l.denominationId === fellowshipB)
    expect(a).toMatchObject({ inReach: true, viaChurch: true, chosen: false })
    expect(b).toMatchObject({ inReach: false, viaChurch: false, chosen: false })

    await setLibraryChoice({
      subjectId: member.subjectId,
      denominationId: fellowshipB,
      enabled: true,
    })
    const after = await libraryChoicesFor(member.subjectId)
    const bAfter = after.find((l: { denominationId: string }) => l.denominationId === fellowshipB)
    expect(bAfter).toMatchObject({ inReach: true, viaChurch: false, chosen: true })
  })

  it('offers every active library to a member with no subject, choosing none', async () => {
    const choices = await libraryChoicesFor(null)
    expect(choices.length).toBeGreaterThan(0)
    expect(choices.every((c: { inReach: boolean }) => !c.inReach)).toBe(true)
  })
})
