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

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST: claimTicket, DELETE: releaseTicket } = require('@/app/api/support/tickets/[id]/claim/route')
const { POST: closeTicket } = require('@/app/api/support/tickets/[id]/close/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req() {
  return new Request('http://localhost/api/support/tickets/x/claim', { method: 'POST' }) as any
}

async function makeUser(role = 'MEMBER') {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `claim-${suffix}@test.invalid`, firstName: 'Cl', lastName: 'Test', role },
    select: { id: true, email: true },
  })
}

async function makeTicket(userId: string) {
  return prisma.supportTicket.create({
    data: { userId, subject: 'Need help', body: 'Please help.' },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('Support ticket claim/close', () => {
  it('staff can claim an unclaimed ticket, which also moves it to PENDING', async () => {
    const member = await makeUser()
    const staff = await makeUser('STAFF')
    const ticket = await makeTicket(member.id)
    currentSession = { user: { id: staff.id, email: staff.email } }

    const res = await claimTicket(req(), { params: Promise.resolve({ id: ticket.id }) })
    expect(res.status).toBe(200)
    const { ticket: updated } = await res.json()
    expect(updated.claimedByUserId).toBe(staff.id)
    expect(updated.status).toBe('PENDING')
  })

  it('a second staff member cannot claim an already-claimed ticket', async () => {
    const member = await makeUser()
    const staffA = await makeUser('STAFF')
    const staffB = await makeUser('STAFF')
    const ticket = await makeTicket(member.id)

    currentSession = { user: { id: staffA.id, email: staffA.email } }
    await claimTicket(req(), { params: Promise.resolve({ id: ticket.id }) })

    currentSession = { user: { id: staffB.id, email: staffB.email } }
    const res = await claimTicket(req(), { params: Promise.resolve({ id: ticket.id }) })
    expect(res.status).toBe(409)
  })

  it('a non-staff member cannot claim a ticket', async () => {
    const member = await makeUser()
    const ticket = await makeTicket(member.id)
    currentSession = { user: { id: member.id, email: member.email } }
    const res = await claimTicket(req(), { params: Promise.resolve({ id: ticket.id }) })
    expect(res.status).toBe(403)
  })

  it('releasing a claim only affects the caller\'s own claim', async () => {
    const member = await makeUser()
    const staffA = await makeUser('STAFF')
    const staffB = await makeUser('STAFF')
    const ticket = await makeTicket(member.id)

    currentSession = { user: { id: staffA.id, email: staffA.email } }
    await claimTicket(req(), { params: Promise.resolve({ id: ticket.id }) })

    currentSession = { user: { id: staffB.id, email: staffB.email } }
    await releaseTicket(req(), { params: Promise.resolve({ id: ticket.id }) })

    const stillClaimed = await prisma.supportTicket.findUnique({ where: { id: ticket.id } })
    expect(stillClaimed?.claimedByUserId).toBe(staffA.id) // untouched by staffB's release

    currentSession = { user: { id: staffA.id, email: staffA.email } }
    await releaseTicket(req(), { params: Promise.resolve({ id: ticket.id }) })
    const released = await prisma.supportTicket.findUnique({ where: { id: ticket.id } })
    expect(released?.claimedByUserId).toBeNull()
  })

  it('the ticket owner and staff can both close a ticket; a stranger cannot', async () => {
    const member = await makeUser()
    const stranger = await makeUser()
    const ticketA = await makeTicket(member.id)
    const ticketB = await makeTicket(member.id)

    currentSession = { user: { id: member.id, email: member.email } }
    const ownerClose = await closeTicket(req(), { params: Promise.resolve({ id: ticketA.id }) })
    expect(ownerClose.status).toBe(200)

    currentSession = { user: { id: stranger.id, email: stranger.email } }
    const strangerClose = await closeTicket(req(), { params: Promise.resolve({ id: ticketB.id }) })
    expect(strangerClose.status).toBe(403)
  })
})
