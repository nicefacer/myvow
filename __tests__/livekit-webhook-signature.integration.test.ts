/**
 * @jest-environment node
 */

/**
 * Follow-up to livekit-webhook.integration.test.ts. That suite mocks
 * WebhookReceiver, so it proves the ROUTING but not that the route actually
 * verifies a real LiveKit signature. This suite uses the REAL WebhookReceiver
 * and signs the Authorization header with the SDK's own AccessToken (the same
 * HS256 + sha256-of-body scheme LiveKit uses), so it is a genuine end-to-end
 * guard: a correctly signed body is accepted, and a tampered body or a token
 * signed with the wrong secret is rejected (401). This is what catches a
 * regression like switching the route from req.text() to req.json(), which
 * would break raw-body verification while every mocked test still passed.
 *
 * Only the finalizers are mocked (no DB). The body is parsed by the real
 * protobuf-es WebhookEvent.fromJson inside receive(), so bodies are built as
 * objects with the real EgressStatus enum value and then serialized. Plain
 * ASCII only.
 */
export {}

import { createHash } from 'crypto'

const mockFinalize = jest.fn()
jest.mock('@/lib/testimonials/egress', () => ({
  finalizeRecording: (...args: unknown[]) => mockFinalize(...args),
}))
const mockFinalizePrayer = jest.fn()
jest.mock('@/lib/prayer/egress', () => ({
  finalizePrayerRecording: (...args: unknown[]) => mockFinalizePrayer(...args),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { AccessToken, EgressStatus } = require('livekit-server-sdk') as typeof import('livekit-server-sdk')
const { POST } = require('@/app/api/webhooks/livekit/route') as typeof import('@/app/api/webhooks/livekit/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const KEY = 'devkey'
const SECRET = 'devsecret-at-least-32-chars-long-xxxx'
const ENV_KEYS = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const
const saved: Record<string, string | undefined> = {}

function endedBody(egressId: string, roomName: string): string {
  return JSON.stringify({
    event: 'egress_ended',
    egressInfo: { egressId, roomName, status: EgressStatus.EGRESS_COMPLETE },
  })
}

/** Mint a LiveKit-shaped webhook token: HS256, issuer=key, sha256(body) claim. */
async function sign(body: string, secret = SECRET, key = KEY): Promise<string> {
  const token = new AccessToken(key, secret, { ttl: '5m' })
  token.sha256 = createHash('sha256').update(body).digest('base64')
  return token.toJwt()
}

function call(body: string, auth: string | null) {
  const headers: Record<string, string> = { 'content-type': 'application/webhook+json' }
  if (auth !== null) headers.authorization = auth
  return POST(new Request('http://localhost/api/webhooks/livekit', { method: 'POST', headers, body }) as never)
}

beforeAll(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k]
  process.env.LIVEKIT_URL = 'wss://lk.example.test'
  process.env.LIVEKIT_API_KEY = KEY
  process.env.LIVEKIT_API_SECRET = SECRET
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
})

describe('POST /api/webhooks/livekit (real signature verification)', () => {
  it('accepts a correctly signed egress_ended body and finalizes it', async () => {
    const body = endedBody('EG_SIGNED', 'testimonial-s1')
    const res = await call(body, await sign(body))
    expect(res.status).toBe(200)
    expect(mockFinalize).toHaveBeenCalledTimes(1)
    expect(mockFinalize.mock.calls[0][0]).toMatchObject({ egressId: 'EG_SIGNED', roomName: 'testimonial-s1' })
    expect(mockFinalizePrayer).not.toHaveBeenCalled()
  })

  it('rejects (401) a body tampered with after signing and finalizes nothing', async () => {
    const original = endedBody('EG_OK', 'testimonial-s2')
    const auth = await sign(original)
    // Same shape, different egressId: the sha256 claim no longer matches the body.
    const tampered = endedBody('EG_EVIL', 'testimonial-s2')
    const res = await call(tampered, auth)
    expect(res.status).toBe(401)
    expect(mockFinalize).not.toHaveBeenCalled()
    expect(mockFinalizePrayer).not.toHaveBeenCalled()
  })

  it('rejects (401) a token signed with the wrong secret', async () => {
    const body = endedBody('EG_X', 'testimonial-s3')
    const res = await call(body, await sign(body, 'a-different-secret-also-32-chars-xx'))
    expect(res.status).toBe(401)
    expect(mockFinalize).not.toHaveBeenCalled()
  })

  it('rejects (401) when the Authorization header is absent', async () => {
    const body = endedBody('EG_Y', 'testimonial-s4')
    const res = await call(body, null)
    expect(res.status).toBe(401)
    expect(mockFinalize).not.toHaveBeenCalled()
  })

  it('verifies a signed non-egress event and returns 200 without finalizing', async () => {
    const body = JSON.stringify({ event: 'room_started' })
    const res = await call(body, await sign(body))
    expect(res.status).toBe(200)
    expect(mockFinalize).not.toHaveBeenCalled()
    expect(mockFinalizePrayer).not.toHaveBeenCalled()
  })
})
