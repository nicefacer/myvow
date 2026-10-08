/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

process.env.LIVEKIT_URL = 'wss://lk.example.test'
process.env.LIVEKIT_API_KEY = 'lk-key'
process.env.LIVEKIT_API_SECRET = 'lk-secret'
process.env.OBJECT_STORE_BUCKET = 'myvow-media'
process.env.OBJECT_STORE_REGION = 'us-east-1'
process.env.OBJECT_STORE_ACCESS_KEY_ID = 'AKIATEST'
process.env.OBJECT_STORE_SECRET_ACCESS_KEY = 'os-secret'

// Never hit real LiveKit: EgressClient + RoomServiceClient are fakes.
const mockStart = jest.fn()
const mockStop = jest.fn()
const mockCreateRoom = jest.fn()
jest.mock('livekit-server-sdk', () => {
  const actual = jest.requireActual('livekit-server-sdk')
  class FakeEgressClient {
    startRoomCompositeEgress(...args: unknown[]) {
      return mockStart(...args)
    }
    stopEgress(...args: unknown[]) {
      return mockStop(...args)
    }
  }
  class FakeRoomServiceClient {
    createRoom(...args: unknown[]) {
      return mockCreateRoom(...args)
    }
  }
  return { ...actual, EgressClient: FakeEgressClient, RoomServiceClient: FakeRoomServiceClient }
})

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { EgressStatus } = require('livekit-server-sdk')
const {
  startPrayerRecording,
  stopPrayerRecording,
  finalizePrayerRecording,
} = require('@/lib/prayer/egress')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniq() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
async function makeUser() {
  return prisma.user.create({
    data: { email: `pegr-${uniq()}@test.invalid`, firstName: 'P', lastName: 'Egr' },
    select: { id: true },
  })
}
async function makeSession() {
  const leader = await makeUser()
  const circle = await prisma.prayerCircle.create({
    data: { name: `Circle ${uniq()}`, description: 'd', leaderUserId: leader.id },
  })
  const session = await prisma.prayerCircleSession.create({
    data: { circleId: circle.id, scheduledAt: new Date(), status: 'LIVE', recordRequested: true },
  })
  return { leader, circle, session }
}
const fakeStore = (size: number | null) => ({
  head: jest.fn(async () => (size === null ? null : { contentType: 'video/mp4', contentLength: size })),
})

beforeEach(() => {
  mockStart.mockReset()
  mockStop.mockReset()
  mockCreateRoom.mockReset()
  mockCreateRoom.mockResolvedValue({})
  mockStart.mockImplementation(async () => ({ egressId: `eg_${uniq()}` }))
  mockStop.mockResolvedValue({})
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('startPrayerRecording', () => {
  it('creates a PENDING prayer-recording MediaObject owned by the leader, starts egress to that key, persists ids', async () => {
    const { leader, circle, session } = await makeSession()

    await startPrayerRecording(session)

    const after = await prisma.prayerCircleSession.findUnique({ where: { id: session.id } })
    expect(after.egressId).toMatch(/^eg_/)
    expect(after.recordingMediaId).toBeTruthy()

    const media = await prisma.mediaObject.findUnique({ where: { id: after.recordingMediaId } })
    expect(media.status).toBe('PENDING')
    expect(media.purpose).toBe('prayer-recording')
    expect(media.ownerUserId).toBe(leader.id)
    expect(media.scopeId).toBe(circle.id.toLowerCase())
    expect(media.contentType).toBe('video/mp4')
    expect(media.key).toContain(media.id)

    expect(mockStart).toHaveBeenCalledTimes(1)
    const [room, output] = mockStart.mock.calls[0]
    expect(room).toBe(`prayer-${session.id}`)
    expect(output.filepath).toBe(media.key)
    expect(output.output.case).toBe('s3')
    expect(output.output.value.bucket).toBe('myvow-media')
  })

  it('creates the LiveKit room before starting egress, and still starts if createRoom throws', async () => {
    const a = await makeSession()
    await startPrayerRecording(a.session)
    expect(mockCreateRoom).toHaveBeenCalledWith({ name: `prayer-${a.session.id}` })
    expect(mockCreateRoom.mock.invocationCallOrder[0]).toBeLessThan(mockStart.mock.invocationCallOrder[0])

    mockStart.mockClear()
    mockCreateRoom.mockRejectedValue(new Error('already exists'))
    const b = await makeSession()
    await startPrayerRecording(b.session)
    expect(mockStart).toHaveBeenCalledTimes(1)
    const after = await prisma.prayerCircleSession.findUnique({ where: { id: b.session.id } })
    expect(after.egressId).toBeTruthy()
  })

  it('owner is the circle leader even when only {id, circleId} is passed', async () => {
    const { leader, session } = await makeSession()
    await startPrayerRecording({ id: session.id, circleId: session.circleId })
    const after = await prisma.prayerCircleSession.findUnique({ where: { id: session.id } })
    const media = await prisma.mediaObject.findUnique({ where: { id: after.recordingMediaId } })
    expect(media.ownerUserId).toBe(leader.id)
  })
})

describe('stopPrayerRecording', () => {
  it('stops the egress when one is recorded, and is a no-op otherwise', async () => {
    const { session } = await makeSession()
    await stopPrayerRecording(session)
    expect(mockStop).not.toHaveBeenCalled()
    await stopPrayerRecording({ ...session, egressId: 'eg_x' })
    expect(mockStop).toHaveBeenCalledWith('eg_x')
  })
})

describe('finalizePrayerRecording', () => {
  async function recorded() {
    const { session: s } = await makeSession()
    await startPrayerRecording(s)
    return prisma.prayerCircleSession.findUnique({ where: { id: s.id } })
  }
  const complete = (egressId: string) => ({ egressId, status: EgressStatus.EGRESS_COMPLETE })

  it('flips media READY with the real size and sets recordedAt; creates no testimonial; idempotent', async () => {
    const session = await recorded()
    const tBefore = await prisma.testimonial.count()

    await finalizePrayerRecording(complete(session.egressId), fakeStore(4096))

    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('READY')
    expect(media.sizeBytes).toBe(4096)
    const after = await prisma.prayerCircleSession.findUnique({ where: { id: session.id } })
    expect(after.recordedAt).toBeInstanceOf(Date)

    await finalizePrayerRecording(complete(session.egressId), fakeStore(4096))
    const again = await prisma.prayerCircleSession.findUnique({ where: { id: session.id } })
    expect(again.recordedAt.getTime()).toBe(after.recordedAt.getTime())
    expect(await prisma.testimonial.count()).toBe(tBefore)
  })

  it('prefers the webhook size over head', async () => {
    const session = await recorded()
    const store = { head: jest.fn(async () => { throw new Error('boom') }) }
    await finalizePrayerRecording(
      { ...complete(session.egressId), fileResults: [{ size: BigInt(777) }] },
      store
    )
    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('READY')
    expect(media.sizeBytes).toBe(777)
  })

  it('two concurrent finalizes: media READY once, recordedAt set once, no testimonial', async () => {
    const session = await recorded()
    const tBefore = await prisma.testimonial.count()
    const info = complete(session.egressId)

    await Promise.all([finalizePrayerRecording(info, fakeStore(2048)), finalizePrayerRecording(info, fakeStore(2048))])

    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('READY')
    expect(media.sizeBytes).toBe(2048)
    const after = await prisma.prayerCircleSession.findUnique({ where: { id: session.id } })
    expect(after.recordedAt).toBeInstanceOf(Date)
    expect(await prisma.testimonial.count()).toBe(tBefore)
  })

  it('does nothing for a non-complete status', async () => {
    const session = await recorded()
    await finalizePrayerRecording(
      { egressId: session.egressId, status: EgressStatus.EGRESS_ACTIVE },
      fakeStore(100)
    )
    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('PENDING')
    const after = await prisma.prayerCircleSession.findUnique({ where: { id: session.id } })
    expect(after.recordedAt).toBeNull()
  })

  it('stays PENDING when the object is missing and there is no webhook size', async () => {
    for (const store of [fakeStore(null), { head: jest.fn(async () => { throw new Error('boom') }) }]) {
      const session = await recorded()
      await finalizePrayerRecording(complete(session.egressId), store)
      const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
      expect(media.status).toBe('PENDING')
      const after = await prisma.prayerCircleSession.findUnique({ where: { id: session.id } })
      expect(after.recordedAt).toBeNull()
    }
  })
})
