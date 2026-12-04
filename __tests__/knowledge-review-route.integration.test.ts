/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * The route a reviewer's click actually reaches.
 *
 * recordReviewDecision is already covered in knowledge-rights.integration;
 * what is only reachable here is who may call it. The page is guarded by a
 * layout, which does nothing for a POST sent straight at the endpoint, so this
 * is the only place the API's own guard is exercised.
 *
 * Every refusal is checked twice, as the page-grants route test does: that the
 * response says no, and that the document's reviewStatus is unchanged. A route
 * that answered 401 after writing would pass the first check alone, and
 * "refused" would mean "told off, but done".
 *
 * Runs against myvow_test.
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

let currentSession: unknown = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { NextRequest } = require('next/server')
const { prisma } = require('@/lib/prisma')
const { POST } = require('@/app/api/admin/knowledge-review/[id]/route')
const { ownerForChurch } = require('@/lib/knowledge/owner')
const { setGrantedPages } = require('@/lib/admin-pages/grants')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()
let sequence = 0
const suffix = () => `${RUN}-${(sequence += 1)}`

let admin: { id: string }
let grantedStaff: { id: string }
let plainStaff: { id: string }

async function createUser(label: string, role: string): Promise<{ id: string }> {
  return prisma.user.create({
    data: {
      email: `kr-route-${label}-${suffix()}@test.invalid`,
      firstName: 'Fixture',
      lastName: label,
      role,
      ...(role === 'STAFF' ? { isStaff: true } : {}),
    },
    select: { id: true },
  })
}

/** A document waiting for review, in an institution library so it waits. */
async function pendingDocument(): Promise<{ id: string }> {
  const s = suffix()
  const church = await prisma.church.create({
    data: { name: `Lib ${s}`, slug: `kr-route-lib-${s}` },
    select: { id: true },
  })
  const ownerId = await ownerForChurch(church.id)
  return prisma.knowledgeDocument.create({
    data: {
      churchId: church.id,
      ownerId,
      title: `Doc ${s}`,
      sourceType: 'TEXT',
      status: 'READY',
      reviewStatus: 'PENDING_REVIEW',
    },
    select: { id: true },
  })
}

function signedInAs(user: { id: string }, role: string) {
  currentSession = { user: { id: user.id, role } }
}

function post(documentId: string, body: unknown) {
  return POST(
    new NextRequest(`http://localhost/api/admin/knowledge-review/${documentId}`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: documentId }) }
  )
}

async function statusOf(documentId: string): Promise<string> {
  const row = await prisma.knowledgeDocument.findUnique({
    where: { id: documentId },
    select: { reviewStatus: true },
  })
  return row.reviewStatus
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  admin = await createUser('admin', 'ADMIN')
  grantedStaff = await createUser('granted', 'STAFF')
  plainStaff = await createUser('plain', 'STAFF')
  await setGrantedPages({
    userId: grantedStaff.id,
    pageKeys: ['knowledge-submissions'],
    actorId: admin.id,
  })
})

beforeEach(() => {
  signedInAs(admin, 'ADMIN')
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('who may record a decision', () => {
  it('refuses a caller who is not signed in, and changes nothing', async () => {
    currentSession = null
    const doc = await pendingDocument()
    expect((await post(doc.id, { decision: 'APPROVED' })).status).toBe(401)
    expect(await statusOf(doc.id)).toBe('PENDING_REVIEW')
  })

  it('refuses a staff member without the grant, and changes nothing', async () => {
    const doc = await pendingDocument()
    signedInAs(plainStaff, 'STAFF')
    const res = await post(doc.id, { decision: 'APPROVED' })
    expect(res.status).toBe(401)
    expect(typeof (await res.json()).error).toBe('string')
    expect(await statusOf(doc.id)).toBe('PENDING_REVIEW')
  })

  it('admits a staff member who holds the grant', async () => {
    const doc = await pendingDocument()
    signedInAs(grantedStaff, 'STAFF')
    expect((await post(doc.id, { decision: 'APPROVED' })).status).toBe(200)
    expect(await statusOf(doc.id)).toBe('APPROVED')
  })

  // The session token keeps saying ADMIN until the person signs in again, so a
  // route that trusted it would let someone decide after being demoted.
  it('goes by the role in the database, not the one the token still carries', async () => {
    const doc = await pendingDocument()
    const demoted = await createUser('demoted', 'STAFF')
    signedInAs(demoted, 'ADMIN')
    expect((await post(doc.id, { decision: 'APPROVED' })).status).toBe(401)
    expect(await statusOf(doc.id)).toBe('PENDING_REVIEW')
  })
})

describe('what the route accepts', () => {
  // Checked by message, not just by status, and with a reason supplied as
  // well as without. Both matter: every unrecognised value also trips the
  // missing-reason check inside recordReviewDecision, so a test that asked
  // only for "400" passed with the allowlist deleted. And a value of
  // undefined is worse than a wrong one -- Prisma reads undefined as "leave
  // this field alone", so without the allowlist it answers 200 while the
  // document's status never moves.
  it('refuses a decision it does not recognise, by name', async () => {
    const doc = await pendingDocument()
    for (const decision of ['approved', 'DELETED', '', 7, null, undefined, {}, ['APPROVED']]) {
      for (const note of [undefined, 'a reason']) {
        const res = await post(doc.id, { decision, note })
        expect(res.status).toBe(400)
        expect((await res.json()).error).toMatch(/decision must be one of/)
        expect(await statusOf(doc.id)).toBe('PENDING_REVIEW')
      }
    }
  })

  it('refuses a body that is not JSON', async () => {
    const doc = await pendingDocument()
    expect((await post(doc.id, 'not json')).status).toBe(400)
    expect(await statusOf(doc.id)).toBe('PENDING_REVIEW')
  })

  // The reason is what the uploader reads. A rejection without one tells them
  // nothing, so it is refused -- and as 400, the reviewer's mistake, not 500.
  it('refuses a rejection with no reason, as a 400', async () => {
    const doc = await pendingDocument()
    for (const note of [undefined, null, '', '   ']) {
      const res = await post(doc.id, { decision: 'REJECTED', note })
      expect(res.status).toBe(400)
      expect(await statusOf(doc.id)).toBe('PENDING_REVIEW')
    }
  })

  it('refuses a request for changes with no reason, as a 400', async () => {
    const doc = await pendingDocument()
    const res = await post(doc.id, { decision: 'CHANGES_REQUESTED' })
    expect(res.status).toBe(400)
    expect(await statusOf(doc.id)).toBe('PENDING_REVIEW')
  })

  it('records a rejection that carries a reason, and the reviewer', async () => {
    const doc = await pendingDocument()
    expect((await post(doc.id, { decision: 'REJECTED', note: 'Scanned from a book.' })).status)
      .toBe(200)
    const row = await prisma.knowledgeDocument.findUnique({
      where: { id: doc.id },
      select: { reviewStatus: true, reviewNote: true, reviewedByUserId: true },
    })
    expect(row.reviewStatus).toBe('REJECTED')
    expect(row.reviewNote).toBe('Scanned from a book.')
    expect(row.reviewedByUserId).toBe(admin.id)
  })

  // Both halves of this were wrong at first and neither was visible from the
  // outside. Prisma puts a listing of the surrounding source into its error
  // messages, so the excerpt of the missing-reason check travelled inside the
  // message for a failed update: a route that classified by matching "needs a
  // reason" called a database fault the reviewer's mistake, and a route that
  // returned err.message handed the browser an absolute server path and the
  // source of the function that failed.
  it('REGRESSION: answers 500 for a missing document, and leaks nothing', async () => {
    const res = await post('00000000-0000-0000-0000-000000000000', { decision: 'APPROVED' })
    expect(res.status).toBe(500)

    const error = (await res.json()).error as string
    expect(error).toBe('That decision could not be recorded.')
    expect(error).not.toMatch(/\/home\/|\/src\/|\.ts:|prisma\./i)
    expect(error).not.toMatch(/needs a reason/)
  })

  // The same classification bug, from the other side: the reviewer's own
  // mistake must still reach them as a 400 with words they can act on.
  it('REGRESSION: still tells the reviewer what they got wrong', async () => {
    const doc = await pendingDocument()
    const res = await post(doc.id, { decision: 'REJECTED' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/needs a reason/)
  })
})
