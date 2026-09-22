/**
 * @jest-environment node
 *
 * A church's crisis contacts, against the real test database.
 *
 * "Dedicated crisis routing" that never breaks the promise a church cannot see
 * a member's crisis: the row is the church's own care line, shown to that
 * church's members. The load-bearing test is the scoping -- a member only ever
 * sees the contacts of churches they ACTIVELY belong to, an inactive contact is
 * not shown, and one church's line never reaches another's members.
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
  crisisContactsForUser,
  createChurchCrisisContact,
  deleteChurchCrisisContact,
  listChurchCrisisContacts,
} = require('@/lib/church/crisis-contacts')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = Date.now()
const churchIds: string[] = []
const userIds: string[] = []

async function makeChurch(): Promise<string> {
  const c = await prisma.church.create({
    data: { name: `Crisis ${RUN}-${churchIds.length}`, slug: `crisis-${RUN}-${churchIds.length}` },
    select: { id: true },
  })
  churchIds.push(c.id)
  return c.id
}
async function makeUser(label: string): Promise<string> {
  const u = await prisma.user.create({
    data: { email: `crisis-${label}-${RUN}@test.invalid`, firstName: 'C', lastName: label },
    select: { id: true },
  })
  userIds.push(u.id)
  return u.id
}
async function join(churchId: string, userId: string, status = 'ACTIVE') {
  await prisma.churchMembership.create({ data: { churchId, userId, status } })
}

afterAll(async () => {
  await prisma.churchCrisisContact.deleteMany({ where: { churchId: { in: churchIds } } })
  await prisma.churchMembership.deleteMany({ where: { churchId: { in: churchIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.church.deleteMany({ where: { id: { in: churchIds } } })
  await prisma.$disconnect()
})

describe('createChurchCrisisContact', () => {
  it('requires a phone or a url', async () => {
    const churchId = await makeChurch()
    expect(await createChurchCrisisContact(churchId, { label: 'no way to reach' })).toEqual({
      ok: false,
      reason: 'no_contact_method',
    })
    const ok = await createChurchCrisisContact(churchId, { label: 'Care line', phone: '+1 555 0100' })
    expect(ok.ok).toBe(true)
  })
})

describe('crisisContactsForUser', () => {
  it('shows a member only their active churches active contacts, shaped for the screen', async () => {
    const churchA = await makeChurch()
    const churchB = await makeChurch()
    const member = await makeUser('member')
    await join(churchA, member)

    await createChurchCrisisContact(churchA, { label: 'A pastoral line', phone: '+1 (555) 111-2222', detail: 'After hours' })
    await createChurchCrisisContact(churchA, { label: 'A chaplain (URL)', url: 'https://a.example/care' })
    await createChurchCrisisContact(churchB, { label: 'B line', phone: '+1 555 999 0000' })

    const seen = await crisisContactsForUser(member)
    const labels = seen.map((c: { label: string }) => c.label).sort()
    // Church A's two, never church B's.
    expect(labels).toEqual(['A chaplain (URL)', 'A pastoral line'])

    const phone = seen.find((c: { label: string }) => c.label === 'A pastoral line')
    expect(phone.href).toBe('tel:+15551112222') // punctuation stripped for the tel: href
    expect(phone.number).toBe('+1 (555) 111-2222')
    const link = seen.find((c: { label: string }) => c.label === 'A chaplain (URL)')
    expect(link.href).toBe('https://a.example/care')
    expect(link.number).toBeNull()
  })

  it('does not show an inactive contact', async () => {
    const churchId = await makeChurch()
    const member = await makeUser('inactive-test')
    await join(churchId, member)
    const created = await createChurchCrisisContact(churchId, { label: 'to disable', phone: '+1 555 0001' })
    await prisma.churchCrisisContact.update({ where: { id: created.id }, data: { active: false } })

    expect(await crisisContactsForUser(member)).toEqual([])
  })

  it('shows nothing to someone whose membership is not active', async () => {
    const churchId = await makeChurch()
    const invited = await makeUser('invited')
    await join(churchId, invited, 'INVITED')
    await createChurchCrisisContact(churchId, { label: 'members only', phone: '+1 555 0002' })
    expect(await crisisContactsForUser(invited)).toEqual([])
  })
})

describe('deleteChurchCrisisContact', () => {
  it('deletes only within the given church', async () => {
    const churchA = await makeChurch()
    const churchB = await makeChurch()
    const inA = await createChurchCrisisContact(churchA, { label: 'in A', phone: '+1 555 0003' })

    // Church B cannot delete church A's contact by id.
    expect(await deleteChurchCrisisContact(churchB, inA.id)).toBe(false)
    expect(await deleteChurchCrisisContact(churchA, inA.id)).toBe(true)
    expect(await listChurchCrisisContacts(churchA)).toHaveLength(0)
  })
})
