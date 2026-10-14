/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { GET: getDirectory } = require('@/app/api/groups/directory/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const createdGroupIds: string[] = []
let ownerId: string

function req(qs = '') {
  return new Request(`http://localhost/api/groups/directory${qs}`) as any
}

async function makeGroup(name: string, overrides: Record<string, unknown> = {}) {
  const g = await prisma.group.create({
    data: {
      name: `${name}-${suffix}`,
      description: `${name} description`,
      createdByUserId: ownerId,
      inviteCode: `dir-${name}-${suffix}`,
      isListed: true,
      state: 'CA',
      zip: '90210',
      contactInfo: 'leader@example.test',
      meetingSchedule: 'Tuesdays 7pm',
      mode: 'BOTH',
      programActivities: ['BIBLE_STUDY', 'PRAYER'],
      ...overrides,
    },
  })
  createdGroupIds.push(g.id)
  return g
}

const mine = (groups: any[]) => groups.filter((g) => g.name.endsWith(suffix))

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)

  const owner = await prisma.user.create({
    data: { email: `gdir-${suffix}@test.invalid`, firstName: 'Dir', lastName: 'Owner' },
    select: { id: true },
  })
  ownerId = owner.id

  const ca = await makeGroup('ca')
  await makeGroup('tx', { state: 'TX', zip: '73301', mode: 'OFFLINE' })
  await makeGroup('online', { state: 'ONLINE', zip: '55555', mode: 'ONLINE' })
  await makeGroup('unlisted', { isListed: false })

  // Member content that must never surface in the public payload.
  await prisma.groupMembership.create({ data: { groupId: ca.id, userId: ownerId, role: 'OWNER' } })
  await prisma.groupPost.create({
    data: { groupId: ca.id, authorId: ownerId, content: 'SECRET-POST-BODY' },
  })
})

afterAll(async () => {
  await prisma.groupPost.deleteMany({ where: { groupId: { in: createdGroupIds } } })
  await prisma.groupMembership.deleteMany({ where: { groupId: { in: createdGroupIds } } })
  await prisma.group.deleteMany({ where: { id: { in: createdGroupIds } } })
  await prisma.user.deleteMany({ where: { id: ownerId } })
  await prisma.$disconnect()
})

describe('GET /api/groups/directory (public, no auth)', () => {
  it('?state=CA returns only the CA group', async () => {
    const res = await getDirectory(req('?state=CA'))
    expect(res.status).toBe(200)
    const { groups } = await res.json()
    expect(groups.every((g: any) => g.state === 'CA')).toBe(true)
    expect(mine(groups).map((g) => g.name)).toEqual([`ca-${suffix}`])
  })

  it('lowercase state is normalized', async () => {
    const { groups } = await (await getDirectory(req('?state=tx'))).json()
    expect(mine(groups).map((g) => g.name)).toEqual([`tx-${suffix}`])
  })

  it('?state=ONLINE returns the online group', async () => {
    const { groups } = await (await getDirectory(req('?state=ONLINE'))).json()
    expect(mine(groups).map((g) => g.name)).toEqual([`online-${suffix}`])
  })

  it('no state returns all listed groups and excludes the unlisted one', async () => {
    const { groups } = await (await getDirectory(req())).json()
    expect(mine(groups).map((g) => g.name).sort()).toEqual(
      [`ca-${suffix}`, `online-${suffix}`, `tx-${suffix}`].sort()
    )
  })

  it('never emits a ZIP for an ONLINE group, but keeps it for in-person groups', async () => {
    const online = mine((await (await getDirectory(req('?state=ONLINE'))).json()).groups)[0]
    expect(online.zip).toBeNull()
    const all = await (await getDirectory(req())).json()
    expect(JSON.stringify(all)).not.toContain('55555')
    const tx = mine((await (await getDirectory(req('?state=TX'))).json()).groups)[0]
    expect(tx.zip).toBe('73301')
  })

  it('an invalid state is a 400', async () => {
    const res = await getDirectory(req('?state=ZZ'))
    expect(res.status).toBe(400)
  })

  it('returns only discovery fields and leaks no post or member content', async () => {
    const res = await getDirectory(req('?state=CA'))
    const body = await res.json()
    const g = mine(body.groups)[0]
    expect(Object.keys(g).sort()).toEqual(
      [
        'contactInfo',
        'description',
        'id',
        'meetingSchedule',
        'memberCount',
        'mode',
        'name',
        'programActivities',
        'state',
        'zip',
      ].sort()
    )
    expect(g.memberCount).toBe(1)
    const raw = JSON.stringify(body)
    expect(raw).not.toContain('SECRET-POST-BODY')
    expect(raw).not.toContain('inviteCode')
    expect(raw).not.toContain(`dir-ca-${suffix}`)
    expect(raw).not.toContain(ownerId)
  })
})
