/**
 * @jest-environment node
 */
import { isLiveKitConfigured, createAccessToken } from '@/lib/livekit/livekit'

const KEYS = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const
const saved: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k]
})
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

function decodePayload(jwt: string): any {
  const part = jwt.split('.')[1]
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
}

describe('isLiveKitConfigured', () => {
  it('is false when the env is unset', () => {
    for (const k of KEYS) delete process.env[k]
    expect(isLiveKitConfigured()).toBe(false)
  })

  it('is false when only some vars are set', () => {
    for (const k of KEYS) delete process.env[k]
    process.env.LIVEKIT_URL = 'wss://example.test'
    process.env.LIVEKIT_API_KEY = 'key'
    expect(isLiveKitConfigured()).toBe(false)
  })

  it('is true when all three are set', () => {
    process.env.LIVEKIT_URL = 'wss://example.test'
    process.env.LIVEKIT_API_KEY = 'key'
    process.env.LIVEKIT_API_SECRET = 'secret-secret-secret-secret-1234'
    expect(isLiveKitConfigured()).toBe(true)
  })
})

describe('createAccessToken', () => {
  beforeEach(() => {
    process.env.LIVEKIT_URL = 'wss://example.test'
    process.env.LIVEKIT_API_KEY = 'devkey'
    process.env.LIVEKIT_API_SECRET = 'secret-secret-secret-secret-1234'
  })

  it('returns a JWT carrying the room, roomJoin grant and identity, never the secret', async () => {
    const jwt = await createAccessToken({
      room: 'prayer-abc',
      identity: 'user-1',
      name: 'Grace',
      canPublish: true,
    })
    expect(jwt.split('.')).toHaveLength(3)
    const p = decodePayload(jwt)
    expect(p.sub).toBe('user-1')
    expect(p.iss).toBe('devkey')
    expect(p.video.room).toBe('prayer-abc')
    expect(p.video.roomJoin).toBe(true)
    expect(p.video.canPublish).toBe(true)
    expect(p.video.canSubscribe).toBe(true)
    expect(p.video.canPublishData).toBe(true)
    expect(jwt).not.toContain('secret-secret')
  })

  it('honours canPublish=false', async () => {
    const jwt = await createAccessToken({ room: 'prayer-x', identity: 'u2', canPublish: false })
    expect(decodePayload(jwt).video.canPublish).toBe(false)
  })
})
