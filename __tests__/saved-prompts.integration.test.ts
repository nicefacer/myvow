/**
 * @jest-environment node
 *
 * Saved ChatRestore prompts -- the Team plan's shared workspace.
 *
 * The load-bearing rule is visibility: a person sees their own prompts plus the
 * CHURCH-scoped prompts of churches they ACTIVELY belong to, and nothing else.
 * A wrong join here would leak one team's workspace to another, so the tests
 * build three people across two churches and assert exactly who sees what.
 */
export {}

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
const {
  createSavedPrompt,
  listVisiblePrompts,
  updateSavedPrompt,
  deleteSavedPrompt,
} = require('@/lib/prompts/saved-prompts')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = Date.now()
const churchIds: string[] = []
const userIds: string[] = []

async function makeChurch(): Promise<string> {
  const c = await prisma.church.create({
    data: { name: `Prompt ${RUN}-${churchIds.length}`, slug: `prompt-${RUN}-${churchIds.length}` },
    select: { id: true },
  })
  churchIds.push(c.id)
  return c.id
}

async function makeUser(label: string): Promise<string> {
  const u = await prisma.user.create({
    data: { email: `prompt-${label}-${RUN}@test.invalid`, firstName: 'P', lastName: label },
    select: { id: true },
  })
  userIds.push(u.id)
  return u.id
}

async function join(churchId: string, userId: string, role = 'MEMBER', status = 'ACTIVE') {
  await prisma.churchMembership.create({ data: { churchId, userId, role, status } })
}

const titlesFor = (views: { title: string }[]) => views.map((v) => v.title).sort()

afterAll(async () => {
  await prisma.savedPrompt.deleteMany({ where: { authorUserId: { in: userIds } } })
  await prisma.churchMembership.deleteMany({ where: { churchId: { in: churchIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.church.deleteMany({ where: { id: { in: churchIds } } })
  await prisma.$disconnect()
})

describe('visibility', () => {
  it('shows a person their own prompts and their church shared ones, and nobody else theirs', async () => {
    const churchA = await makeChurch()
    const churchB = await makeChurch()
    const alice = await makeUser('alice') // church A
    const bob = await makeUser('bob') // church A
    const carol = await makeUser('carol') // church B
    await join(churchA, alice)
    await join(churchA, bob)
    await join(churchB, carol)

    await createSavedPrompt({ authorUserId: alice, title: 'alice-private', body: 'x', scope: 'PRIVATE' })
    await createSavedPrompt({ authorUserId: alice, title: 'A-shared', body: 'x', scope: 'CHURCH', churchId: churchA })
    await createSavedPrompt({ authorUserId: carol, title: 'B-shared', body: 'x', scope: 'CHURCH', churchId: churchB })

    // Alice: her private + her church's shared.
    expect(titlesFor(await listVisiblePrompts(alice))).toEqual(['A-shared', 'alice-private'])
    // Bob (same church, different person): the shared one only, not alice's private.
    expect(titlesFor(await listVisiblePrompts(bob))).toEqual(['A-shared'])
    // Carol (other church): only her own church's shared prompt.
    expect(titlesFor(await listVisiblePrompts(carol))).toEqual(['B-shared'])
  })

  it('marks which prompts belong to the requesting user', async () => {
    const church = await makeChurch()
    const dan = await makeUser('dan')
    const eve = await makeUser('eve')
    await join(church, dan)
    await join(church, eve)
    await createSavedPrompt({ authorUserId: dan, title: 'dans', body: 'x', scope: 'CHURCH', churchId: church })

    const forEve = await listVisiblePrompts(eve)
    expect(forEve.find((p: { title: string }) => p.title === 'dans')?.mine).toBe(false)
    const forDan = await listVisiblePrompts(dan)
    expect(forDan.find((p: { title: string }) => p.title === 'dans')?.mine).toBe(true)
  })

  it('stops a non-member sharing into a church they do not belong to', async () => {
    const church = await makeChurch()
    const outsider = await makeUser('outsider')
    const result = await createSavedPrompt({
      authorUserId: outsider,
      title: 'intruder',
      body: 'x',
      scope: 'CHURCH',
      churchId: church,
    })
    expect(result).toEqual({ ok: false, reason: 'not_a_member' })
  })
})

describe('editing and deleting', () => {
  it('lets the author edit, and refuses a non-author non-admin', async () => {
    const church = await makeChurch()
    const author = await makeUser('author')
    const other = await makeUser('other')
    await join(church, author)
    await join(church, other)
    const created = await createSavedPrompt({ authorUserId: author, title: 't', body: 'x', scope: 'CHURCH', churchId: church })

    expect(await updateSavedPrompt(other, created.id, { title: 'hijack' })).toEqual({ ok: false, reason: 'forbidden' })
    expect(await updateSavedPrompt(author, created.id, { title: 'renamed' })).toEqual({ ok: true })
  })

  it('lets a church admin delete a prompt shared into their church', async () => {
    const church = await makeChurch()
    const author = await makeUser('member-author')
    const admin = await makeUser('church-admin')
    await join(church, author, 'MEMBER')
    await join(church, admin, 'ADMIN')
    const created = await createSavedPrompt({ authorUserId: author, title: 'shared', body: 'x', scope: 'CHURCH', churchId: church })

    expect(await deleteSavedPrompt(admin, created.id)).toEqual({ ok: true })
    expect(await prisma.savedPrompt.findUnique({ where: { id: created.id } })).toBeNull()
  })

  it('turning a prompt PRIVATE clears its church, removing it from the shared workspace', async () => {
    const church = await makeChurch()
    const author = await makeUser('scoper')
    const teammate = await makeUser('teammate')
    await join(church, author)
    await join(church, teammate)
    const created = await createSavedPrompt({ authorUserId: author, title: 'demote', body: 'x', scope: 'CHURCH', churchId: church })

    expect((await listVisiblePrompts(teammate)).some((p: { title: string }) => p.title === 'demote')).toBe(true)
    await updateSavedPrompt(author, created.id, { scope: 'PRIVATE' })
    expect((await listVisiblePrompts(teammate)).some((p: { title: string }) => p.title === 'demote')).toBe(false)

    const row = await prisma.savedPrompt.findUnique({ where: { id: created.id } })
    expect(row.churchId).toBeNull()
  })
})
