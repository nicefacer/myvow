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

// Both refusals are counted. Mocked rather than exercised against the database
// because what matters here is what the route hands the recorder -- in
// particular what it does NOT hand it.
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))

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
import { recordFirewallEvent as recordFirewallEventImpl } from '@/lib/firewall-events'
import { POST } from '@/app/api/counseling/consent/route'

const openSessionWithConsent = openSessionWithConsentImpl as jest.Mock
const recordFirewallEvent = recordFirewallEventImpl as jest.Mock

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

    // Asserted against the other refusal's own response rather than against
    // the string 'NPP_REQUIRED', which could not fail after the line above.
    // What has to hold is that a client can tell the two apart on both the
    // status and the code: one is a page to read, the other is not.
    openSessionWithConsent.mockRejectedValue(new NppRequiredError())
    const nppRes = await POST(post())
    const npp = await nppRes.json()
    expect(nppRes.status).not.toBe(res.status)
    expect(npp.code).not.toBe(payload.code)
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

  /**
   * Both gates refuse silently from the member's point of view, and both can
   * refuse for reasons that are nothing to do with the member in front of
   * them: hasLiveBaa answers false when no agreement is seeded at all, so an
   * environment that never ran the seed refuses every clinical match while
   * telling each member their therapist is unavailable. Nobody reports that as
   * systemic. A counted row is what turns it into a number somebody can look
   * at.
   */
  describe('what the refusals leave behind', () => {
    it('counts a BAA refusal', async () => {
      openSessionWithConsent.mockRejectedValue(new BaaRequiredError(COUNSELOR_ID))

      await POST(post())

      expect(recordFirewallEvent).toHaveBeenCalledTimes(1)
      expect(recordFirewallEvent).toHaveBeenCalledWith(
        expect.objectContaining({ verdictKind: 'BAA_REQUIRED', route: 'counseling/consent' })
      )
    })

    it('counts an NPP refusal', async () => {
      openSessionWithConsent.mockRejectedValue(new NppRequiredError())

      await POST(post())

      expect(recordFirewallEvent).toHaveBeenCalledTimes(1)
      expect(recordFirewallEvent).toHaveBeenCalledWith(
        expect.objectContaining({ verdictKind: 'NPP_REQUIRED', route: 'counseling/consent' })
      )
    })

    // The one thing this row must never carry. FirewallEvent has no counselor
    // column and is not a clinical table; the member's subjectId sitting beside
    // their therapist's id -- in ruleId, or anywhere else on the row -- would
    // re-link the two in exactly the place the pseudonym exists to keep them
    // apart. The id belongs in the log line, which is asserted separately.
    it('does not put the counselor id on the event', async () => {
      openSessionWithConsent.mockRejectedValue(new BaaRequiredError(COUNSELOR_ID))

      await POST(post())

      const event = recordFirewallEvent.mock.calls[0][0]
      expect(JSON.stringify(event)).not.toContain(COUNSELOR_ID)
      expect(event.subjectId).toBe('subj-1')
    })

    it('keeps the counselor id in the log, where an operator can chase it', async () => {
      openSessionWithConsent.mockRejectedValue(new BaaRequiredError(COUNSELOR_ID))

      await POST(post())

      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining('no live BAA'),
        expect.objectContaining({ counselorId: COUNSELOR_ID })
      )
    })

    // A 500 is already loud. Counting it here would put database outages in
    // the same series as gate refusals, which is the series someone will use
    // to answer "is the gate refusing everybody".
    it('does not count a genuine failure as a refusal', async () => {
      openSessionWithConsent.mockRejectedValue(new Error('connection terminated'))

      await POST(post())

      expect(recordFirewallEvent).not.toHaveBeenCalled()
    })
  })

  it('still reports a genuine failure as one', async () => {
    openSessionWithConsent.mockRejectedValue(new Error('connection terminated'))

    const res = await POST(post())
    expect(res.status).toBe(500)
  })
})
