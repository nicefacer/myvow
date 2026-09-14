/**
 * POST /api/counseling/consent -- how the two clinical gates reach a member.
 *
 * Both refusals are things the member must be told apart from a failure, and
 * they are told apart from each other too: one is a page to read, the other is
 * paperwork that is not theirs. The route is where a typed error becomes a
 * status code and a machine-readable code, so this is where that mapping is
 * pinned.
 */
let currentSession: unknown = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

jest.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: jest.fn() } } }))

jest.mock('@/lib/consent', () => {
  const actual = jest.requireActual('@/lib/consent')
  return {
    NppRequiredError: actual.NppRequiredError,
    BaaRequiredError: actual.BaaRequiredError,
    openSessionWithConsent: jest.fn(),
  }
})

import { prisma } from '@/lib/prisma'
import {
  BaaRequiredError,
  NppRequiredError,
  openSessionWithConsent as openSessionWithConsentImpl,
} from '@/lib/consent'
import { POST } from '@/app/api/counseling/consent/route'

const openSessionWithConsent = openSessionWithConsentImpl as jest.Mock

const COUNSELOR_ID = '11111111-1111-4111-8111-111111111111'

function post(body: unknown = { counselorId: COUNSELOR_ID }): Request {
  return new Request('http://localhost/api/counseling/consent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// The route logs the counselor id on a BAA refusal, and the message on a
// genuine failure. Both are deliberate; silenced so they do not read as a
// broken suite.
let logged: jest.SpyInstance
afterEach(() => logged.mockRestore())

beforeEach(() => {
  jest.clearAllMocks()
  logged = jest.spyOn(console, 'error').mockImplementation(() => {})
  currentSession = { user: { email: 'member@test.invalid' } }
  ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ subjectId: 'subj-1' })
  openSessionWithConsent.mockResolvedValue({ sessionId: 'sess-1' })
})

describe('POST /api/counseling/consent', () => {
  it('opens the session on the happy path', async () => {
    const res = await POST(post())
    expect(res.status).toBe(201)
    await expect(res.json()).resolves.toEqual({ sessionId: 'sess-1' })
  })

  // A reading step, not a failure. The code is what lets the client send the
  // member to the notice instead of showing them red text.
  it('refuses a member who has not read the notice with NPP_REQUIRED', async () => {
    openSessionWithConsent.mockRejectedValue(new NppRequiredError())

    const res = await POST(post())
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toMatchObject({ code: 'NPP_REQUIRED' })
  })

  // The member has done nothing wrong and there is nothing for them to sign.
  // A distinct code, because the client must NOT send them to a document.
  it('refuses an unsigned counselor with its own code, not NPP_REQUIRED', async () => {
    openSessionWithConsent.mockRejectedValue(new BaaRequiredError(COUNSELOR_ID))

    const res = await POST(post())
    expect(res.status).toBe(409)
    const payload = await res.json()
    expect(payload.code).toBe('BAA_REQUIRED')
    expect(payload.code).not.toBe('NPP_REQUIRED')
  })

  // Whose paperwork is outstanding is not the member's to know, and it is not
  // something they can act on. The id is carried on the error for us, and it
  // stays on our side of the wire.
  it('does not name the counselor in the refusal it shows the member', async () => {
    openSessionWithConsent.mockRejectedValue(new BaaRequiredError(COUNSELOR_ID))

    const payload = await (await POST(post())).json()
    expect(JSON.stringify(payload)).not.toContain(COUNSELOR_ID)
    expect(JSON.stringify(payload)).not.toMatch(/business associate/i)
  })

  // The member should not be told to try the same therapist again in a
  // moment; what unblocks them is a different therapist, or us.
  it('tells the member what they can actually do about it', async () => {
    openSessionWithConsent.mockRejectedValue(new BaaRequiredError(COUNSELOR_ID))

    const payload = await (await POST(post())).json()
    expect(payload.error).toMatch(/another (therapist|counselor)|choose|different/i)
  })

  it('still reports a genuine failure as one', async () => {
    openSessionWithConsent.mockRejectedValue(new Error('connection terminated'))

    const res = await POST(post())
    expect(res.status).toBe(500)
  })
})
