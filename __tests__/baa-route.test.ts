/**
 * POST /api/counseling/baa -- the counselor's click-through signature on the
 * HIPAA Business Associate Agreement.
 *
 * Two things here are load-bearing beyond the usual route checks. The signing
 * counselor comes from the session and never from the body, because a
 * counselorId in the request would let one counselor bind another. And
 * `agreed` must be literally true, because an unchecked box has to be a
 * refusal rather than a recorded signature.
 */
let currentSession: unknown = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    counselor: { findUnique: jest.fn() },
  },
}))

jest.mock('@/lib/baa', () => ({ signBaa: jest.fn() }))

import { prisma } from '@/lib/prisma'
import { signBaa as signBaaImpl } from '@/lib/baa'
import { POST } from '@/app/api/counseling/baa/route'

const signBaa = signBaaImpl as jest.Mock

const SIGNED_AT = new Date('2026-09-13T10:00:00.000Z')

/** Each test gets its own counselor so the per-counselor rate limiter never bleeds. */
let seq = 0
function freshCounselorId(): string {
  seq += 1
  return `coun-${Date.now()}-${seq}`
}

const GOOD_BODY = {
  signerName: 'Dana Reed',
  signerTitle: 'Licensed Clinical Social Worker',
  signerEmail: 'dana@clinic.invalid',
  agreed: true,
}

function post(body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/counseling/baa', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': '198.51.100.4',
      'user-agent': 'jest-agent',
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

/** A signed-in, approved clinical counselor. Returns their id. */
function signedInAsCounselor(
  overrides: { isApproved?: boolean; providerType?: string } = {}
): string {
  const id = freshCounselorId()
  currentSession = { user: { email: 'dana@clinic.invalid' } }
  ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'user-1' })
  ;(prisma.counselor.findUnique as jest.Mock).mockResolvedValue({
    id,
    isApproved: overrides.isApproved ?? true,
    providerType: overrides.providerType ?? 'CLINICAL_THERAPIST',
  })
  return id
}

beforeEach(() => {
  jest.clearAllMocks()
  currentSession = null
  signBaa.mockResolvedValue({ id: 'baa-1', signedAt: SIGNED_AT })
})

describe('POST /api/counseling/baa', () => {
  it('refuses a signed-out caller with a code the client can act on', async () => {
    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toMatchObject({ code: 'AUTH_REQUIRED' })
    expect(signBaa).not.toHaveBeenCalled()
  })

  // A signed-in member is not a business associate. Only a counselor can bind
  // themselves to this agreement.
  it('refuses a signed-in caller who is not a counselor', async () => {
    currentSession = { user: { email: 'member@test.invalid' } }
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'user-2' })
    ;(prisma.counselor.findUnique as jest.Mock).mockResolvedValue(null)

    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toMatchObject({ code: 'NOT_A_COUNSELOR' })
    expect(signBaa).not.toHaveBeenCalled()
  })

  // Approval is what says this person was vetted. A signature from an
  // unapproved applicant would put a live agreement behind a counselor the
  // matching gate should never have reached anyway.
  it('refuses a counselor who has not been approved', async () => {
    signedInAsCounselor({ isApproved: false })

    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toMatchObject({ code: 'NOT_A_COUNSELOR' })
    expect(signBaa).not.toHaveBeenCalled()
  })

  // A pastoral coach has no PHI to put under an agreement. They used to be
  // refused only incidentally, by signBaa failing to find a clinical
  // extension, and told to complete credentialing -- advice for a lane they
  // are not in. The route selects providerType; it now reads it.
  it('refuses a pastoral coach in their own terms, not as missing credentials', async () => {
    signedInAsCounselor({ providerType: 'PASTORAL_COACH' })

    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(403)
    const payload = await res.json()
    expect(payload.code).toBe('NOT_A_CLINICAL_PROVIDER')
    expect(payload.error).not.toMatch(/credentialing/i)
    expect(signBaa).not.toHaveBeenCalled()
  })

  it('records the signature once and returns when it was signed', async () => {
    const counselorId = signedInAsCounselor()

    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ signedAt: SIGNED_AT.toISOString() })

    expect(signBaa).toHaveBeenCalledTimes(1)
    expect(signBaa).toHaveBeenCalledWith({
      counselorId,
      signerName: 'Dana Reed',
      signerTitle: 'Licensed Clinical Social Worker',
      signerEmail: 'dana@clinic.invalid',
      ipAddress: '198.51.100.4',
      userAgent: 'jest-agent',
    })
  })

  // The whole reason counselorId is not in the schema. A body value would let
  // one counselor sign an agreement binding another, and the row would name
  // the wrong business associate for as long as it is retained.
  it('signs for the session counselor even when the body names another', async () => {
    const counselorId = signedInAsCounselor()

    const res = await POST(post({ ...GOOD_BODY, counselorId: 'coun-someone-else' }))
    expect(res.status).toBe(200)

    const arg = signBaa.mock.calls[0][0]
    expect(arg.counselorId).toBe(counselorId)
    expect(arg.counselorId).not.toBe('coun-someone-else')
  })

  /**
   * The proxy headers reach VarChar(45) and VarChar(300) columns, and there is
   * no Prisma middleware trimming them.
   *
   * x-forwarded-for is a list: two IPv6 hops is 79 characters. Untrimmed,
   * Postgres raises 22001, Prisma raises P2000, the duplicate branch does not
   * match it, and the counselor gets a 500 -- which means they can never sign,
   * so every clinical match with them is refused BAA_REQUIRED forever, and
   * recordFirewallEvent never surfaces it because the failure is a 500 rather
   * than a refusal.
   */
  describe('proxy headers', () => {
    const TWO_IPV6_HOPS =
      '2001:0db8:85a3:0000:0000:8a2e:0370:7334, 2001:0db8:85a3:0000:0000:8a2e:0370:7335'

    it('keeps the first hop of an over-long x-forwarded-for', async () => {
      signedInAsCounselor()
      // The premise of the test, pinned so a shorter fixture cannot make it
      // pass by never overflowing in the first place.
      expect(TWO_IPV6_HOPS.length).toBeGreaterThan(45)

      await POST(post(GOOD_BODY, { 'x-forwarded-for': TWO_IPV6_HOPS }))

      const ipAddress: string = signBaa.mock.calls[0][0].ipAddress
      expect(ipAddress).toBe('2001:0db8:85a3:0000:0000:8a2e:0370:7334')
      expect(ipAddress.length).toBeLessThanOrEqual(45)
    })

    it('truncates an over-long user agent', async () => {
      signedInAsCounselor()

      await POST(post(GOOD_BODY, { 'user-agent': `Mozilla/5.0 ${'x'.repeat(600)}` }))

      const userAgent: string = signBaa.mock.calls[0][0].userAgent
      expect(userAgent).toHaveLength(300)
      expect(userAgent.startsWith('Mozilla/5.0 ')).toBe(true)
    })
  })

  // A church id would reach signBaa's sole-counterparty guard and throw, but
  // it must not get that far: this route signs for a counselor, full stop.
  it('ignores a churchId in the body', async () => {
    signedInAsCounselor()

    await POST(post({ ...GOOD_BODY, churchId: 'church-1' }))
    expect(signBaa.mock.calls[0][0].churchId).toBeUndefined()
  })

  // Not decoration: an unchecked box has to be a refusal, or the agreement is
  // recorded as accepted by someone who never accepted it.
  it('refuses an unchecked agreement box', async () => {
    signedInAsCounselor()

    const res = await POST(post({ ...GOOD_BODY, agreed: false }))
    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toMatchObject({ code: 'INVALID_BODY' })
    expect(signBaa).not.toHaveBeenCalled()
  })

  it.each([
    ['a missing name', { ...GOOD_BODY, signerName: undefined }],
    ['a blank name', { ...GOOD_BODY, signerName: '   ' }],
    ['a malformed email', { ...GOOD_BODY, signerEmail: 'not-an-email' }],
    ['a missing agreement flag', { signerName: 'D', signerTitle: 'T', signerEmail: 'd@x.invalid' }],
    ['an over-long title', { ...GOOD_BODY, signerTitle: 'x'.repeat(151) }],
  ])('refuses %s without writing anything', async (_label, body) => {
    signedInAsCounselor()

    const res = await POST(post(body))
    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toMatchObject({ code: 'INVALID_BODY' })
    expect(signBaa).not.toHaveBeenCalled()
  })

  it('refuses a body that is not JSON at all', async () => {
    signedInAsCounselor()

    const res = await POST(
      new Request('http://localhost/api/counseling/baa', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'not json',
      })
    )
    expect(res.status).toBe(400)
    expect(signBaa).not.toHaveBeenCalled()
  })

  // The signature is stored trimmed, so the route must not be the thing that
  // lets a padded field through as a different string.
  it('trims the signer fields before they are recorded', async () => {
    signedInAsCounselor()

    await POST(
      post({ ...GOOD_BODY, signerName: '  Dana Reed  ', signerEmail: ' dana@clinic.invalid ' })
    )
    const arg = signBaa.mock.calls[0][0]
    expect(arg.signerName).toBe('Dana Reed')
    expect(arg.signerEmail).toBe('dana@clinic.invalid')
  })
})

describe('POST /api/counseling/baa, when signBaa refuses', () => {
  let logged: jest.SpyInstance

  beforeEach(() => {
    logged = jest.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => logged.mockRestore())

  // Credentialing is a step the counselor can finish, not a failure. It is
  // told apart by `name` rather than by a regex on the message, which is why
  // baa.ts types it in the first place.
  it('tells a counselor with no clinical credentials what is missing', async () => {
    signedInAsCounselor()
    signBaa.mockRejectedValue(
      Object.assign(new Error('no clinical extension'), {
        name: 'ClinicalCredentialsRequiredError',
      })
    )

    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ code: 'CREDENTIALS_REQUIRED' })
  })

  // An altered agreement is an operational alarm, not something the person at
  // the keyboard can act on, and the detail belongs in the log rather than in
  // the response.
  it('does not hand an altered agreement back to the signer', async () => {
    signedInAsCounselor()
    signBaa.mockRejectedValue(
      Object.assign(new Error('Agreement baa-doc-1 has been altered since it was sealed'), {
        name: 'BaaDocumentAlteredError',
      })
    )

    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(500)
    const payload = await res.json()
    expect(JSON.stringify(payload)).not.toMatch(/altered/i)
  })

  it('reports a second signature as already signed rather than as a failure', async () => {
    signedInAsCounselor()
    signBaa.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    )

    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(409)
    await expect(res.json()).resolves.toMatchObject({ code: 'ALREADY_SIGNED' })
  })

  it('does not report a failed signature as signed', async () => {
    signedInAsCounselor()
    signBaa.mockRejectedValue(new Error('connection terminated'))

    const res = await POST(post(GOOD_BODY))
    expect(res.status).toBe(500)
    const payload = await res.json()
    expect(payload.signedAt).toBeUndefined()
  })
})
