/**
 * @jest-environment node
 */

/**
 * The staff/payroll write routes: admin-only, and they store ciphertext.
 *
 * Set up the database once with:  npm run test:db:reset
 */

// Forces TS to treat this file as a module rather than a global script. Without
// it, top-level `const TEST_DB`/`PrismaClient`/`prisma` collide under `tsc`
// with the same names in __tests__/connect-sync.integration.test.ts, which
// uses the identical require-based harness pattern and has no import/export
// of its own either. No runtime effect -- Jest already scopes each test file
// as its own CommonJS module.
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

// Controls what getServerSession returns for each test.
let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

// The contact-details precondition is not what these suites are about.
//
// requireContactDetails gates checkout and staff onboarding on an address and
// phone being on file (src/lib/contact-details-guard.ts), which is why these
// routes started answering 428 and these assertions started reading 200/201
// against it. Mocked to "the caller may proceed", as coach-offers-routes and
// coach-product-order-routes already do, so each suite keeps testing its own
// subject rather than re-testing the guard.
jest.mock('@/lib/contact-details-guard', () => ({
  requireContactDetails: jest.fn(async () => null),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST: staffPost, GET: staffGet } = require('@/app/api/staff/route')
const { POST: payrollPost } = require('@/app/api/payroll/route')
// Cast so `openJson`'s real (generic) signature survives the require -- a
// bare `require()` types as `any`, and `openJson<string>(...)` below fails
// tsc with "Untyped function calls may not accept type arguments" otherwise.
// Purely a compile-time annotation; still a plain require() at runtime.
const { openJson } = require('@/lib/payroll/crypto') as typeof import('@/lib/payroll/crypto')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body: unknown, url = 'http://localhost/api') {
  return new Request(url, { method: 'POST', body: JSON.stringify(body) }) as any
}

async function makeUser(role: string) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `payroll-${suffix}@test.invalid`, firstName: 'Pay', lastName: 'Roll', role },
    select: { id: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { currentSession = null })

describe('POST /api/staff', () => {
  it('rejects a non-admin with 403', async () => {
    // A real non-admin row: the route resolves the role through
    // userFromSession, so an id that is in no table is 401 (unauthenticated),
    // not the 403 this test is about.
    const coach = await makeUser('COACH')
    currentSession = { user: { id: coach.id, role: 'COACH' } }
    const res = await staffPost(req({ userId: 'u', employeeId: 'E1', department: 'D', position: 'P', salary: 1000 }))
    expect(res.status).toBe(403)
  })

  it('as an admin, seals taxInfo and bankAccount as ciphertext', async () => {
    const staffUser = await makeUser('STAFF')
    const admin = await makeUser('ADMIN')
    currentSession = { user: { id: admin.id, role: 'ADMIN' } }

    const res = await staffPost(
      req({
        userId: staffUser.id,
        employeeId: `E-${Date.now()}`,
        department: 'Ops',
        position: 'Analyst',
        salary: 5000,
        taxInfo: { federalRate: 0.22 },
        bankAccount: 'acct-000111',
      })
    )
    expect(res.status).toBe(201)

    const row = await prisma.staff.findFirst({
      where: { userId: staffUser.id },
      select: { taxInfo: true, bankAccount: true },
    })
    expect(Buffer.isBuffer(row.taxInfo)).toBe(true)
    // Ciphertext, not the plaintext.
    expect(row.taxInfo.toString('utf8')).not.toContain('federalRate')
    expect(openJson(row.taxInfo)).toEqual({ federalRate: 0.22 })
    expect(openJson<string>(row.bankAccount)).toBe('acct-000111')
  })

  it('GET returns no encrypted fields to the client', async () => {
    const admin = await makeUser('ADMIN')
    currentSession = { user: { id: admin.id, role: 'ADMIN' } }
    const res = await staffGet(new Request('http://localhost/api/staff') as any)
    const body = await res.json()
    for (const s of body.staff) {
      expect(s).not.toHaveProperty('taxInfo')
      expect(s).not.toHaveProperty('bankAccount')
    }
  })
})

describe('POST /api/payroll', () => {
  it('rejects a non-admin with 403', async () => {
    // See the note in POST /api/staff: a real row, or this is a 401.
    const coach = await makeUser('COACH')
    currentSession = { user: { id: coach.id, role: 'COACH' } }
    const res = await payrollPost(
      req({ staffId: 's', periodStart: '2026-01-01', periodEnd: '2026-01-31', grossSalary: 5000, netSalary: 4000 })
    )
    expect(res.status).toBe(403)
  })

  it('as an admin, seals deductions as ciphertext', async () => {
    const staffUser = await makeUser('STAFF')
    const admin = await makeUser('ADMIN')
    currentSession = { user: { id: admin.id, role: 'ADMIN' } }
    const staff = await prisma.staff.create({
      data: {
        userId: staffUser.id,
        employeeId: `E-${Date.now()}-p`,
        department: 'Ops',
        position: 'A',
        salary: 5000,
        hireDate: new Date(),
      },
      select: { id: true },
    })

    const res = await payrollPost(
      req({
        staffId: staff.id,
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        grossSalary: 5000,
        netSalary: 4000,
        deductions: { tax: 800, insurance: 200 },
      })
    )
    expect(res.status).toBe(201)

    const row = await prisma.payrollRecord.findFirst({
      where: { staffId: staff.id },
      select: { deductions: true },
    })
    expect(Buffer.isBuffer(row.deductions)).toBe(true)
    expect(openJson(row.deductions)).toEqual({ tax: 800, insurance: 200 })
  })
})
