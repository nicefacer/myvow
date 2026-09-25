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
// supportAgent degrades to { shouldEscalate: true } without a key -- deterministic.
delete process.env.TOGETHER_API_KEY

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST: aiChat } = require('@/app/api/support/ai-chat/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body: unknown) {
  return new Request('http://localhost/api/support/ai-chat', { method: 'POST', body: JSON.stringify(body) }) as any
}

async function makeUser(tier?: 'STANDER' | 'MIRACLE') {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const user = await prisma.user.create({
    data: { email: `sup-${suffix}@test.invalid`, firstName: 'Sup', lastName: 'Test' },
    select: { id: true, email: true },
  })
  if (tier) await prisma.covenantSubscription.create({ data: { userId: user.id, tier, status: 'ACTIVE' } })
  return user
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('Instant AI support agent -> ticket escalation', () => {
  it('escalates (no model key) and opens a NORMAL-priority ticket for a FREE user', async () => {
    const u = await makeUser()
    currentSession = { user: { id: u.id, email: u.email } }

    const res = await aiChat(req({ message: 'How do I cancel my subscription?' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.shouldEscalate).toBe(true)
    expect(body.ticketId).toBeTruthy()

    const ticket = await prisma.supportTicket.findUnique({ where: { id: body.ticketId } })
    expect(ticket?.userId).toBe(u.id)
    expect(ticket?.priority).toBe('NORMAL')
    expect(ticket?.category).toBe('AI escalation')

    const messages = await prisma.supportMessage.findMany({ where: { ticketId: body.ticketId } })
    expect(messages.length).toBeGreaterThan(0)
  })

  it('a STANDER user escalates to a PRIORITY ticket, never hard-coded', async () => {
    const u = await makeUser('STANDER')
    currentSession = { user: { id: u.id, email: u.email } }

    const res = await aiChat(req({ message: 'I need help with billing.' }))
    const body = await res.json()
    const ticket = await prisma.supportTicket.findUnique({ where: { id: body.ticketId } })
    expect(ticket?.priority).toBe('PRIORITY')
  })

  it('401s an unauthenticated request', async () => {
    currentSession = null
    const res = await aiChat(req({ message: 'Hello?' }))
    expect(res.status).toBe(401)
  })
})
