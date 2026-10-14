/**
 * @jest-environment node
 */

/**
 * The best-effort recording wiring on the two "go live" start routes:
 *   POST /api/testimonials/live/[id]/start
 *   POST /api/prayer-circles/[id]/sessions/[sessionId]/start
 *
 * The egress library itself is covered by the *-egress integration suites;
 * what is under test HERE is the route-level gate around it:
 *   - recording starts only when the session opted in (recordRequested) AND
 *     egress is configured;
 *   - a failure to start egress never fails going live (still 200);
 *   - a session that did not opt in, or a deployment without egress, starts
 *     no recording.
 * Every collaborator (auth, the lifecycle startSession, isEgressConfigured,
 * the start-recording helper, prisma) is mocked, so no DB or LiveKit is
 * touched. Plain ASCII only.
 */
export {}

// --- testimonials route mocks -------------------------------------------------
const tUserId = jest.fn()
jest.mock('@/lib/testimonials/route-user', () => ({ currentTestimonialUserId: () => tUserId() }))
const tStartSession = jest.fn()
jest.mock('@/lib/testimonials/live-sessions', () => ({ startSession: (...a: unknown[]) => tStartSession(...a) }))
const tIsEgressConfigured = jest.fn()
const tStartRecording = jest.fn()
jest.mock('@/lib/testimonials/egress', () => ({
  isEgressConfigured: () => tIsEgressConfigured(),
  startSessionRecording: (...a: unknown[]) => tStartRecording(...a),
}))
const tFindUnique = jest.fn()
jest.mock('@/lib/prisma', () => ({ prisma: { testimonialLiveSession: { findUnique: (...a: unknown[]) => tFindUnique(...a) } } }))

// --- prayer route mocks -------------------------------------------------------
const pUserId = jest.fn()
jest.mock('@/lib/prayer/route-user', () => ({ currentUserId: () => pUserId() }))
const pStartSession = jest.fn()
jest.mock('@/lib/prayer/sessions', () => ({ startSession: (...a: unknown[]) => pStartSession(...a) }))
const pIsEgressConfigured = jest.fn()
jest.mock('@/lib/livekit/egress', () => ({ isEgressConfigured: () => pIsEgressConfigured() }))
const pStartRecording = jest.fn()
jest.mock('@/lib/prayer/egress', () => ({ startPrayerRecording: (...a: unknown[]) => pStartRecording(...a) }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { POST: testimonialStart } = require('@/app/api/testimonials/live/[id]/start/route') as typeof import('@/app/api/testimonials/live/[id]/start/route')
const { POST: prayerStart } = require('@/app/api/prayer-circles/[id]/sessions/[sessionId]/start/route') as typeof import('@/app/api/prayer-circles/[id]/sessions/[sessionId]/start/route')
/* eslint-enable @typescript-eslint/no-require-imports */

function callTestimonial(id = 'sess1') {
  return testimonialStart(new Request('http://localhost/x', { method: 'POST' }) as never, { params: Promise.resolve({ id }) })
}
function callPrayer(id = 'circle1', sessionId = 'sess1') {
  return prayerStart(new Request('http://localhost/x', { method: 'POST' }) as never, {
    params: Promise.resolve({ id, sessionId }),
  })
}

let warn: jest.SpyInstance
beforeEach(() => {
  jest.clearAllMocks()
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => warn.mockRestore())

describe('POST /api/testimonials/live/[id]/start -- recording wiring', () => {
  beforeEach(() => {
    tUserId.mockResolvedValue('host1')
    tStartSession.mockResolvedValue({ ok: true, session: { id: 'sess1', status: 'LIVE' } })
  })

  it('starts recording when the session opted in and egress is configured', async () => {
    const full = { id: 'sess1', hostUserId: 'host1', recordRequested: true }
    tFindUnique.mockResolvedValue(full)
    tIsEgressConfigured.mockReturnValue(true)
    const res = await callTestimonial()
    expect(res.status).toBe(200)
    expect(tStartRecording).toHaveBeenCalledTimes(1)
    expect(tStartRecording).toHaveBeenCalledWith(full)
  })

  it('does not start recording when the session did not opt in', async () => {
    tFindUnique.mockResolvedValue({ id: 'sess1', hostUserId: 'host1', recordRequested: false })
    tIsEgressConfigured.mockReturnValue(true)
    expect((await callTestimonial()).status).toBe(200)
    expect(tStartRecording).not.toHaveBeenCalled()
  })

  it('does not start recording when egress is not configured', async () => {
    tFindUnique.mockResolvedValue({ id: 'sess1', hostUserId: 'host1', recordRequested: true })
    tIsEgressConfigured.mockReturnValue(false)
    expect((await callTestimonial()).status).toBe(200)
    expect(tStartRecording).not.toHaveBeenCalled()
  })

  it('still returns 200 (session goes live) when starting the recording throws', async () => {
    tFindUnique.mockResolvedValue({ id: 'sess1', hostUserId: 'host1', recordRequested: true })
    tIsEgressConfigured.mockReturnValue(true)
    tStartRecording.mockRejectedValue(new Error('egress down'))
    expect((await callTestimonial()).status).toBe(200)
    expect(tStartRecording).toHaveBeenCalledTimes(1)
  })

  it('does not attempt recording when the lifecycle rejects the start', async () => {
    tStartSession.mockResolvedValue({ ok: false, reason: 'bad_state' })
    expect((await callTestimonial()).status).toBe(409)
    expect(tFindUnique).not.toHaveBeenCalled()
    expect(tStartRecording).not.toHaveBeenCalled()
  })

  it('is 404 when the caller is not the host', async () => {
    tStartSession.mockResolvedValue({ ok: false, reason: 'not_found' })
    expect((await callTestimonial()).status).toBe(404)
    expect(tStartRecording).not.toHaveBeenCalled()
  })

  it('is 401 for an unauthenticated caller and never touches the lifecycle', async () => {
    tUserId.mockResolvedValue(null)
    expect((await callTestimonial()).status).toBe(401)
    expect(tStartSession).not.toHaveBeenCalled()
    expect(tStartRecording).not.toHaveBeenCalled()
  })
})

describe('POST /api/prayer-circles/[id]/sessions/[sessionId]/start -- recording wiring', () => {
  beforeEach(() => {
    pUserId.mockResolvedValue('leader1')
  })

  it('starts recording when the session opted in and egress is configured', async () => {
    const session = { id: 'sess1', circleId: 'circle1', recordRequested: true, status: 'LIVE' }
    pStartSession.mockResolvedValue({ ok: true, session })
    pIsEgressConfigured.mockReturnValue(true)
    expect((await callPrayer()).status).toBe(200)
    expect(pStartRecording).toHaveBeenCalledTimes(1)
    expect(pStartRecording).toHaveBeenCalledWith(session)
  })

  it('does not start recording when the session did not opt in', async () => {
    pStartSession.mockResolvedValue({ ok: true, session: { id: 'sess1', circleId: 'circle1', recordRequested: false } })
    pIsEgressConfigured.mockReturnValue(true)
    expect((await callPrayer()).status).toBe(200)
    expect(pStartRecording).not.toHaveBeenCalled()
  })

  it('does not start recording when egress is not configured', async () => {
    pStartSession.mockResolvedValue({ ok: true, session: { id: 'sess1', circleId: 'circle1', recordRequested: true } })
    pIsEgressConfigured.mockReturnValue(false)
    expect((await callPrayer()).status).toBe(200)
    expect(pStartRecording).not.toHaveBeenCalled()
  })

  it('still returns 200 (session goes live) when starting the recording throws', async () => {
    pStartSession.mockResolvedValue({ ok: true, session: { id: 'sess1', circleId: 'circle1', recordRequested: true } })
    pIsEgressConfigured.mockReturnValue(true)
    pStartRecording.mockRejectedValue(new Error('egress down'))
    expect((await callPrayer()).status).toBe(200)
    expect(pStartRecording).toHaveBeenCalledTimes(1)
  })

  it('does not attempt recording when the lifecycle rejects the start', async () => {
    pStartSession.mockResolvedValue({ ok: false, reason: 'bad_state' })
    pIsEgressConfigured.mockReturnValue(true)
    expect((await callPrayer()).status).toBe(409)
    expect(pStartRecording).not.toHaveBeenCalled()
  })

  it('is 401 for an unauthenticated caller and never touches the lifecycle', async () => {
    pUserId.mockResolvedValue(null)
    expect((await callPrayer()).status).toBe(401)
    expect(pStartSession).not.toHaveBeenCalled()
    expect(pStartRecording).not.toHaveBeenCalled()
  })
})
