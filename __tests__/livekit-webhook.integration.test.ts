/**
 * @jest-environment node
 */

/**
 * Slice 18c task 3: the signature-verified LiveKit webhook that finalizes an
 * egress recording. WebhookReceiver and finalizeRecording are mocked so the
 * routing and the verification gate are what is under test.
 */
export {}

const mockReceive = jest.fn()
jest.mock('livekit-server-sdk', () => {
  const actual = jest.requireActual('livekit-server-sdk')
  return {
    ...actual,
    WebhookReceiver: jest.fn().mockImplementation(() => ({ receive: mockReceive })),
  }
})
const mockFinalize = jest.fn()
jest.mock('@/lib/testimonials/egress', () => ({
  finalizeRecording: (...args: unknown[]) => mockFinalize(...args),
}))

const mockFinalizePrayer = jest.fn()
jest.mock('@/lib/prayer/egress', () => ({
  finalizePrayerRecording: (...args: unknown[]) => mockFinalizePrayer(...args),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { EgressStatus } = require('livekit-server-sdk') as typeof import('livekit-server-sdk')
const { POST } = require('@/app/api/webhooks/livekit/route') as typeof import('@/app/api/webhooks/livekit/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const ENV_KEYS = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const
const saved: Record<string, string | undefined> = {}

function setConfigured(on: boolean) {
  for (const k of ENV_KEYS) {
    if (on) process.env[k] = k === 'LIVEKIT_URL' ? 'wss://lk.example.test' : `test-${k}`
    else delete process.env[k]
  }
}

function call(body = '{"event":"egress_ended"}', auth: string | null = 'Bearer signed') {
  const headers: Record<string, string> = { 'content-type': 'application/webhook+json' }
  if (auth !== null) headers.authorization = auth
  return POST(new Request('http://localhost/api/webhooks/livekit', { method: 'POST', headers, body }) as any)
}

beforeAll(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k]
})
afterAll(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})
beforeEach(() => {
  jest.clearAllMocks()
  mockFinalize.mockResolvedValue(undefined)
  mockFinalizePrayer.mockResolvedValue(undefined)
  setConfigured(true)
})

describe('POST /api/webhooks/livekit', () => {
  it('returns 401 and does not finalize when the signature is bad or absent', async () => {
    mockReceive.mockRejectedValue(new Error('invalid authorization header'))
    const res = await call('{"event":"egress_ended"}', null)
    expect(res.status).toBe(401)
    expect(mockFinalize).not.toHaveBeenCalled()
  })

  it('verifies the raw body string with the Authorization header', async () => {
    mockReceive.mockResolvedValue({ event: 'room_started' })
    const raw = '{"event":"room_started"}'
    await call(raw, 'Bearer abc')
    expect(mockReceive).toHaveBeenCalledWith(raw, 'Bearer abc')
  })

  it('finalizes on a verified egress_ended event, passing the full egressInfo', async () => {
    const egressInfo = { egressId: 'EG_1', roomName: 'testimonial-s1', status: EgressStatus.EGRESS_COMPLETE, fileResults: [{ size: BigInt(1234) }] }
    mockReceive.mockResolvedValue({ event: 'egress_ended', egressInfo })
    const res = await call()
    expect(res.status).toBe(200)
    expect(mockFinalize).toHaveBeenCalledTimes(1)
    expect(mockFinalize).toHaveBeenCalledWith(egressInfo)
  })

  it('finalizes on egress_updated only once the egress is complete', async () => {
    const done = { egressId: 'EG_2', roomName: 'testimonial-s2', status: EgressStatus.EGRESS_COMPLETE }
    mockReceive.mockResolvedValue({ event: 'egress_updated', egressInfo: done })
    expect((await call()).status).toBe(200)
    expect(mockFinalize).toHaveBeenCalledWith(done)

    mockFinalize.mockClear()
    mockReceive.mockResolvedValue({
      event: 'egress_updated',
      egressInfo: { egressId: 'EG_2', status: EgressStatus.EGRESS_ACTIVE },
    })
    expect((await call()).status).toBe(200)
    expect(mockFinalize).not.toHaveBeenCalled()
  })

  it('returns 200 without finalizing for an unhandled event type', async () => {
    mockReceive.mockResolvedValue({ event: 'participant_joined' })
    const res = await call()
    expect(res.status).toBe(200)
    expect(mockFinalize).not.toHaveBeenCalled()
  })

  it('is a 200 no-op when LiveKit is not configured', async () => {
    setConfigured(false)
    const res = await call()
    expect(res.status).toBe(200)
    expect(mockReceive).not.toHaveBeenCalled()
    expect(mockFinalize).not.toHaveBeenCalled()
  })

  it('returns 500 when finalizeRecording throws so LiveKit retries', async () => {
    mockReceive.mockResolvedValue({
      event: 'egress_ended',
      egressInfo: { egressId: 'EG_3', roomName: 'testimonial-s3', status: EgressStatus.EGRESS_COMPLETE },
    })
    mockFinalize.mockRejectedValue(new Error('db down'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const res = await call()
    expect(res.status).toBe(500)
    expect(mockFinalize).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('routes a prayer- room to the prayer finalizer and not the testimonial one', async () => {
    const egressInfo = { egressId: 'EG_P', roomName: 'prayer-x', status: EgressStatus.EGRESS_COMPLETE }
    mockReceive.mockResolvedValue({ event: 'egress_ended', egressInfo })
    const res = await call()
    expect(res.status).toBe(200)
    expect(mockFinalizePrayer).toHaveBeenCalledTimes(1)
    expect(mockFinalizePrayer).toHaveBeenCalledWith(egressInfo)
    expect(mockFinalize).not.toHaveBeenCalled()
  })

  it('routes a testimonial- room to the testimonial finalizer and not the prayer one', async () => {
    const egressInfo = { egressId: 'EG_T', roomName: 'testimonial-x', status: EgressStatus.EGRESS_COMPLETE }
    mockReceive.mockResolvedValue({ event: 'egress_ended', egressInfo })
    expect((await call()).status).toBe(200)
    expect(mockFinalize).toHaveBeenCalledWith(egressInfo)
    expect(mockFinalizePrayer).not.toHaveBeenCalled()
  })

  it('falls back to BOTH finalizers when roomName is absent or empty', async () => {
    for (const egressInfo of [
      { egressId: 'EG_N1', status: EgressStatus.EGRESS_COMPLETE },
      { egressId: 'EG_N2', roomName: '', status: EgressStatus.EGRESS_COMPLETE },
    ]) {
      jest.clearAllMocks()
      mockFinalize.mockResolvedValue(undefined)
      mockFinalizePrayer.mockResolvedValue(undefined)
      mockReceive.mockResolvedValue({ event: 'egress_ended', egressInfo })
      expect((await call()).status).toBe(200)
      expect(mockFinalize).toHaveBeenCalledTimes(1)
      expect(mockFinalize).toHaveBeenCalledWith(egressInfo)
      expect(mockFinalizePrayer).toHaveBeenCalledTimes(1)
      expect(mockFinalizePrayer).toHaveBeenCalledWith(egressInfo)
    }
  })

  it('falls back to BOTH finalizers for an unknown room prefix', async () => {
    const egressInfo = { egressId: 'EG_U', roomName: 'mystery-x', status: EgressStatus.EGRESS_COMPLETE }
    mockReceive.mockResolvedValue({ event: 'egress_ended', egressInfo })
    expect((await call()).status).toBe(200)
    expect(mockFinalize).toHaveBeenCalledWith(egressInfo)
    expect(mockFinalizePrayer).toHaveBeenCalledWith(egressInfo)
  })

  it('returns 500 when a fallback finalizer throws', async () => {
    mockReceive.mockResolvedValue({
      event: 'egress_ended',
      egressInfo: { egressId: 'EG_F', status: EgressStatus.EGRESS_COMPLETE },
    })
    mockFinalizePrayer.mockRejectedValue(new Error('db down'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect((await call()).status).toBe(500)
    warn.mockRestore()
  })

  it('returns 500 when the prayer finalizer throws', async () => {
    mockReceive.mockResolvedValue({
      event: 'egress_ended',
      egressInfo: { egressId: 'EG_P2', roomName: 'prayer-y', status: EgressStatus.EGRESS_COMPLETE },
    })
    mockFinalizePrayer.mockRejectedValue(new Error('db down'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect((await call()).status).toBe(500)
    warn.mockRestore()
  })
})
