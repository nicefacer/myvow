/**
 * POST /api/privacy/notice -- the member's click-through on the clinical
 * Notice of Privacy Practices.
 *
 * The route is the only thing standing between a signed-out caller and a row
 * that says a particular member read a particular notice, so what it refuses
 * matters as much as what it records.
 */
let currentSession: unknown = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: jest.fn() } },
}))

jest.mock('@/lib/consent', () => ({ recordNppAcknowledgement: jest.fn() }))

import { prisma } from '@/lib/prisma'
import { recordNppAcknowledgement as recordNppAcknowledgementImpl } from '@/lib/consent'
import { POST } from '@/app/api/privacy/notice/route'

const recordNppAcknowledgement = recordNppAcknowledgementImpl as jest.Mock

/** Each test gets its own subject so the per-subject rate limiter never bleeds. */
let seq = 0
function freshSubject(): string {
  seq += 1
  return `subj-npp-${Date.now()}-${seq}`
}

function post(body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/privacy/notice', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.7',
      'user-agent': 'jest-agent',
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

function signedInAs(subjectId: string) {
  currentSession = { user: { email: 'member@test.invalid' } }
  ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ subjectId })
}

beforeEach(() => {
  jest.clearAllMocks()
  currentSession = null
  recordNppAcknowledgement.mockResolvedValue({ id: 'ack-1' })
})

describe('POST /api/privacy/notice', () => {
  it('refuses a signed-out caller with a code the client can act on', async () => {
    const res = await POST(post())
    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toMatchObject({ code: 'AUTH_REQUIRED' })
    expect(recordNppAcknowledgement).not.toHaveBeenCalled()
  })

  // A session with no subjectId is an account that was never provisioned for
  // counseling. Recording an acknowledgement against `undefined` would write a
  // row nobody can attribute.
  it('refuses a session with no subject id', async () => {
    currentSession = { user: { email: 'member@test.invalid' } }
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ subjectId: null })

    const res = await POST(post())
    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toMatchObject({ code: 'AUTH_REQUIRED' })
    expect(recordNppAcknowledgement).not.toHaveBeenCalled()
  })

  it('records the acknowledgement once and reports it', async () => {
    const subjectId = freshSubject()
    signedInAs(subjectId)

    const res = await POST(post())
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ acknowledged: true })

    expect(recordNppAcknowledgement).toHaveBeenCalledTimes(1)
    expect(recordNppAcknowledgement).toHaveBeenCalledWith({
      subjectId,
      ipAddress: '203.0.113.7',
      userAgent: 'jest-agent',
    })
  })

  // The subject comes from the session, never the request. A body value would
  // decide whose acknowledgement is recorded, which is the same hole the
  // counseling consent route closes.
  it('ignores a body that names another member', async () => {
    const subjectId = freshSubject()
    signedInAs(subjectId)

    const res = await POST(post({ subjectId: 'subj-someone-else', acknowledged: false }))
    expect(res.status).toBe(200)
    expect(recordNppAcknowledgement).toHaveBeenCalledWith(
      expect.objectContaining({ subjectId })
    )
  })

  /**
   * The proxy headers reach VarChar(45) and VarChar(300) columns, and there is
   * no Prisma middleware trimming them.
   *
   * x-forwarded-for is a list: two IPv6 hops is 79 characters. Untrimmed,
   * Postgres raises 22001, Prisma raises P2000, the duplicate branch below
   * does not match it, and the member gets a 500 -- which means they can never
   * record an acknowledgement, so every clinical session they open is refused
   * NPP_REQUIRED forever, silently, with no firewall row to show for it.
   */
  describe('proxy headers', () => {
    const TWO_IPV6_HOPS =
      '2001:0db8:85a3:0000:0000:8a2e:0370:7334, 2001:0db8:85a3:0000:0000:8a2e:0370:7335'

    it('keeps the first hop of an over-long x-forwarded-for', async () => {
      signedInAs(freshSubject())
      // The premise of the test, pinned so a shorter fixture cannot make it
      // pass by never overflowing in the first place.
      expect(TWO_IPV6_HOPS.length).toBeGreaterThan(45)

      await POST(post(undefined, { 'x-forwarded-for': TWO_IPV6_HOPS }))

      const ipAddress: string = recordNppAcknowledgement.mock.calls[0][0].ipAddress
      expect(ipAddress).toBe('2001:0db8:85a3:0000:0000:8a2e:0370:7334')
      expect(ipAddress.length).toBeLessThanOrEqual(45)
    })

    it('truncates an over-long user agent', async () => {
      signedInAs(freshSubject())

      await POST(post(undefined, { 'user-agent': `Mozilla/5.0 ${'x'.repeat(600)}` }))

      const userAgent: string = recordNppAcknowledgement.mock.calls[0][0].userAgent
      expect(userAgent).toHaveLength(300)
      expect(userAgent.startsWith('Mozilla/5.0 ')).toBe(true)
    })
  })

  // A double-submit means the member acknowledged, which is the outcome. The
  // partial unique index makes the second write a no-op rather than a second
  // row nobody can clean up, and the member should not be shown a failure for
  // pressing a button twice.
  it('treats a duplicate acknowledgement as the outcome, not an error', async () => {
    signedInAs(freshSubject())
    recordNppAcknowledgement.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    )

    const res = await POST(post())
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ acknowledged: true })
  })

  // Everything else is a genuine failure -- an altered notice, a database that
  // is down -- and must not be reported as a successful acknowledgement.
  it('does not report an altered notice as acknowledged', async () => {
    signedInAs(freshSubject())
    recordNppAcknowledgement.mockRejectedValue(
      new Error('Notice npp-1 has been altered since it was sealed')
    )
    // The route logs the real cause on purpose; silenced so a deliberate
    // failure does not read as a broken suite.
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(post())
    logged.mockRestore()
    expect(res.status).toBe(500)
    const payload = await res.json()
    expect(payload.acknowledged).toBeUndefined()
    // The message can name a document id and a hash; it is logged, not
    // returned.
    expect(JSON.stringify(payload)).not.toMatch(/altered/i)
  })

  // A member holding the button down should not be able to write a row per
  // keypress into an append-only table.
  it('rate limits a member hammering the endpoint', async () => {
    const subjectId = freshSubject()
    signedInAs(subjectId)

    const statuses: number[] = []
    for (let i = 0; i < 8; i += 1) statuses.push((await POST(post())).status)

    expect(statuses).toContain(429)
    expect(recordNppAcknowledgement.mock.calls.length).toBeLessThan(8)
  })
})
