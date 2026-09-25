/**
 * @jest-environment node
 *
 * GET /api/admin/audit-log/export against the real test database.
 *
 * Three things matter: only an admin may export; the response is a CSV
 * attachment of the matching rows; and the export is itself written to the
 * audit log, because taking a copy of the record of who did what is exactly the
 * kind of action the trail exists to capture.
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

let mockSession: { user: { id?: string; email?: string; role?: string } } | null = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { NextRequest } = require('next/server')
const { GET } = require('@/app/api/admin/audit-log/export/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const RUN = Date.now()
const ENTITY = `SeatTestEntity-${RUN}`

function request(qs = '') {
  return new NextRequest(`http://localhost/api/admin/audit-log/export${qs}`, { method: 'GET' })
}

beforeAll(async () => {
  // A couple of rows to export, on a distinctive entity so the filter isolates them.
  await prisma.auditLog.createMany({
    data: [
      { action: 'UPDATE', entity: ENTITY, entityId: 'x1', userEmail: `actor-${RUN}@test.invalid` },
      { action: 'DELETE', entity: ENTITY, entityId: 'x2', userEmail: `actor-${RUN}@test.invalid` },
    ],
  })
})

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { entity: ENTITY } })
  // The EXPORT rows this test caused, keyed to its own admin.
  await prisma.auditLog.deleteMany({ where: { entity: 'AuditLog', userEmail: `boss-${RUN}@test.invalid` } })
  await prisma.$disconnect()
})

describe('authorisation', () => {
  it('refuses an anonymous caller', async () => {
    mockSession = null
    expect((await GET(request())).status).toBe(401)
  })

  it('refuses a non-admin', async () => {
    mockSession = { user: { id: 'm1', email: 'member@test.invalid', role: 'MEMBER' } }
    expect((await GET(request())).status).toBe(401)
  })
})

describe('an admin export', () => {
  beforeEach(() => {
    mockSession = { user: { id: `boss-${RUN}`, email: `boss-${RUN}@test.invalid`, role: 'ADMIN' } }
  })

  it('returns a CSV attachment of the filtered rows', async () => {
    const res = await GET(request(`?entity=${encodeURIComponent(ENTITY)}`))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/csv')
    expect(res.headers.get('content-disposition')).toContain('attachment; filename="audit-log-')

    const body = await res.text()
    const lines = body.split('\r\n')
    expect(lines[0]).toContain('id,createdAt,action,entity')
    // Two seeded rows for this entity.
    expect(body).toContain('x1')
    expect(body).toContain('x2')
    expect(lines.length).toBeGreaterThanOrEqual(3)
  })

  it('records the export itself in the audit log', async () => {
    await GET(request(`?entity=${encodeURIComponent(ENTITY)}`))
    const logged = await prisma.auditLog.findFirst({
      where: { entity: 'AuditLog', action: 'EXPORT', userEmail: `boss-${RUN}@test.invalid` },
      orderBy: { createdAt: 'desc' },
    })
    expect(logged).not.toBeNull()
    // The filter and the row count are recorded, not the exported content.
    expect(logged.changes).toContain('rowCount')
    expect(logged.changes).toContain(ENTITY)
  })

  it('rejects an invalid action filter', async () => {
    const res = await GET(request('?action=SNOOP'))
    expect(res.status).toBe(400)
  })
})
