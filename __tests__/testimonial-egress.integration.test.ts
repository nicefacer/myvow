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

// LiveKit + object-store env so isEgressConfigured() / egressS3Upload() work.
process.env.LIVEKIT_URL = 'wss://lk.example.test'
process.env.LIVEKIT_API_KEY = 'lk-key'
process.env.LIVEKIT_API_SECRET = 'lk-secret'
process.env.OBJECT_STORE_BUCKET = 'myvow-media'
process.env.OBJECT_STORE_REGION = 'us-east-1'
process.env.OBJECT_STORE_ACCESS_KEY_ID = 'AKIATEST'
process.env.OBJECT_STORE_SECRET_ACCESS_KEY = 'os-secret'

// Never hit real LiveKit: EgressClient is a fake; everything else is the real SDK.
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
  startSessionRecording,
  stopSessionRecording,
  finalizeRecording,
} = require('@/lib/testimonials/egress')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniq() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
async function makeUser(displayName: string | null = 'Pat Host') {
  return prisma.user.create({
    data: { email: `egr-${uniq()}@test.invalid`, firstName: 'Egr', lastName: 'Test', displayName },
    select: { id: true },
  })
}
async function makeCoachProfile(userId: string) {
  return prisma.coachProfile.create({
    data: { userId, handle: `egr-${uniq()}`, displayName: 'Coach', title: 'T', about: 'a' },
    select: { id: true },
  })
}
async function makeSession(hostUserId: string, coachProfileId: string | null = null) {
  return prisma.testimonialLiveSession.create({
    data: { hostUserId, coachProfileId, status: 'LIVE', recordRequested: true },
  })
}
const fakeStore = (size: number | null) => ({
  head: jest.fn(async () => (size === null ? null : { contentType: 'video/mp4', contentLength: size })),
})

beforeEach(() => {
  mockStart.mockReset()
  mockStop.mockReset()
  mockCreateRoom.mockReset()
  mockCreateRoom.mockResolvedValue({})
  mockStart.mockResolvedValue({ egressId: 'eg_test' })
  mockStop.mockResolvedValue({})
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('startSessionRecording', () => {
  it('creates a PENDING testimonial-video MediaObject, starts egress to that key, persists ids', async () => {
    const host = await makeUser()
    const session = await makeSession(host.id)

    await startSessionRecording(session)

    const after = await prisma.testimonialLiveSession.findUnique({ where: { id: session.id } })
    expect(after.egressId).toBe('eg_test')
    expect(after.recordingMediaId).toBeTruthy()

    const media = await prisma.mediaObject.findUnique({ where: { id: after.recordingMediaId } })
    expect(media.status).toBe('PENDING')
    expect(media.purpose).toBe('testimonial-video')
    expect(media.ownerUserId).toBe(host.id)
    expect(media.scopeId).toBe(host.id.toLowerCase())
    expect(media.contentType).toBe('video/mp4')
    expect(media.key).toContain(media.id)

    expect(mockStart).toHaveBeenCalledTimes(1)
    const [room, output] = mockStart.mock.calls[0]
    expect(room).toBe(`testimonial-${session.id}`)
    expect(output.filepath).toBe(media.key)
    expect(output.output.case).toBe('s3')
    expect(output.output.value.bucket).toBe('myvow-media')
  })

  it('creates the LiveKit room before starting egress', async () => {
    const host = await makeUser()
    const session = await makeSession(host.id)

    await startSessionRecording(session)

    expect(mockCreateRoom).toHaveBeenCalledTimes(1)
    expect(mockCreateRoom).toHaveBeenCalledWith({ name: `testimonial-${session.id}` })
    expect(mockCreateRoom.mock.invocationCallOrder[0]).toBeLessThan(mockStart.mock.invocationCallOrder[0])
  })

  it('still starts egress when createRoom throws (room already exists)', async () => {
    const host = await makeUser()
    const session = await makeSession(host.id)
    mockCreateRoom.mockRejectedValue(new Error('already exists'))

    await startSessionRecording(session)

    expect(mockStart).toHaveBeenCalledTimes(1)
    const after = await prisma.testimonialLiveSession.findUnique({ where: { id: session.id } })
    expect(after.egressId).toBe('eg_test')
  })
})

describe('stopSessionRecording', () => {
  it('stops the egress when one is recorded, and is a no-op otherwise', async () => {
    const host = await makeUser()
    const session = await makeSession(host.id)
    await stopSessionRecording(session)
    expect(mockStop).not.toHaveBeenCalled()
    await stopSessionRecording({ ...session, egressId: 'eg_x' })
    expect(mockStop).toHaveBeenCalledWith('eg_x')
  })
})

describe('finalizeRecording', () => {
  async function recorded(coach: boolean) {
    const host = await makeUser()
    const profile = coach ? await makeCoachProfile(host.id) : null
    const session = await makeSession(host.id, profile?.id ?? null)
    mockStart.mockResolvedValue({ egressId: `eg_${uniq()}` })
    await startSessionRecording(session)
    const s = await prisma.testimonialLiveSession.findUnique({ where: { id: session.id } })
    return { host, profile, session: s }
  }

  it('platform session: marks media READY with real size and creates one PENDING Testimonial', async () => {
    const { host, session } = await recorded(false)
    const store = fakeStore(4096)

    await finalizeRecording({ egressId: session.egressId, status: EgressStatus.EGRESS_COMPLETE }, store)

    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('READY')
    expect(media.sizeBytes).toBe(4096)
    const rows = await prisma.testimonial.findMany({ where: { videoMediaId: session.recordingMediaId } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ userId: host.id, body: '', status: 'PENDING', authorDisplayName: 'Pat Host' })

    // idempotent: a second finalize adds nothing
    await finalizeRecording({ egressId: session.egressId, status: EgressStatus.EGRESS_COMPLETE }, store)
    expect(await prisma.testimonial.count({ where: { videoMediaId: session.recordingMediaId } })).toBe(1)
  })

  it('coach session: creates one unpublished CoachTestimonial, once', async () => {
    const { profile, session } = await recorded(true)
    const store = fakeStore(10)

    await finalizeRecording({ egressId: session.egressId, status: EgressStatus.EGRESS_COMPLETE }, store)
    await finalizeRecording({ egressId: session.egressId, status: EgressStatus.EGRESS_COMPLETE }, store)

    const rows = await prisma.coachTestimonial.findMany({ where: { videoMediaId: session.recordingMediaId } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ profileId: profile.id, isPublished: false, authorLabel: 'Pat Host' })
    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('READY')
  })

  it('uses the webhook size when head fails, and a generic name when the host has no displayName', async () => {
    const host = await makeUser(null)
    const session = await makeSession(host.id)
    mockStart.mockResolvedValue({ egressId: `eg_${uniq()}` })
    await startSessionRecording(session)
    const s = await prisma.testimonialLiveSession.findUnique({ where: { id: session.id } })
    const store = { head: jest.fn(async () => { throw new Error('boom') }) }

    await finalizeRecording(
      { egressId: s.egressId, status: EgressStatus.EGRESS_COMPLETE, fileResults: [{ size: BigInt(777) }] },
      store
    )

    const media = await prisma.mediaObject.findUnique({ where: { id: s.recordingMediaId } })
    expect(media.status).toBe('READY')
    expect(media.sizeBytes).toBe(777)
    const t = await prisma.testimonial.findFirst({ where: { videoMediaId: s.recordingMediaId } })
    expect(t.authorDisplayName).toBe('A MyVow member')
  })

  it('does not flip READY or create a testimonial when the object is missing and no webhook size', async () => {
    for (const store of [fakeStore(null), { head: jest.fn(async () => { throw new Error('boom') }) }]) {
      const { session } = await recorded(false)
      await finalizeRecording({ egressId: session.egressId, status: EgressStatus.EGRESS_COMPLETE }, store)
      const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
      expect(media.status).toBe('PENDING')
      expect(await prisma.testimonial.count({ where: { videoMediaId: session.recordingMediaId } })).toBe(0)
    }
  })

  it('two concurrent finalizes create exactly one testimonial', async () => {
    const { session } = await recorded(false)
    const info = { egressId: session.egressId, status: EgressStatus.EGRESS_COMPLETE }

    await Promise.all([finalizeRecording(info, fakeStore(2048)), finalizeRecording(info, fakeStore(2048))])

    expect(await prisma.testimonial.count({ where: { videoMediaId: session.recordingMediaId } })).toBe(1)
    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('READY')
    expect(media.sizeBytes).toBe(2048)
  })

  it('rolls the READY claim back when the testimonial create fails, then a retry succeeds', async () => {
    const { session } = await recorded(false)
    const info = { egressId: session.egressId, status: EgressStatus.EGRESS_COMPLETE }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const appPrisma = require('@/lib/prisma').prisma
    const realTx = appPrisma.$transaction.bind(appPrisma)
    const spy = jest.spyOn(appPrisma, '$transaction').mockImplementationOnce(((fn: (tx: unknown) => unknown) =>
      realTx((tx: any) =>
        fn(
          new Proxy(tx, {
            get: (t, k) =>
              k === 'testimonial'
                ? { ...t.testimonial, create: async () => { throw new Error('create failed') } }
                : t[k as string],
          })
        )
      )) as any)

    await expect(finalizeRecording(info, fakeStore(512))).rejects.toThrow('create failed')
    spy.mockRestore()

    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('PENDING')
    expect(await prisma.testimonial.count({ where: { videoMediaId: session.recordingMediaId } })).toBe(0)

    // redelivery re-claims cleanly
    await finalizeRecording(info, fakeStore(512))
    const after = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(after.status).toBe('READY')
    expect(await prisma.testimonial.count({ where: { videoMediaId: session.recordingMediaId } })).toBe(1)
  })

  it('coach session: media/profile owner mismatch throws and leaves the media PENDING', async () => {
    const { profile, session } = await recorded(true)
    const other = await makeUser()
    await prisma.coachProfile.update({ where: { id: profile.id }, data: { userId: other.id } })

    await expect(
      finalizeRecording({ egressId: session.egressId, status: EgressStatus.EGRESS_COMPLETE }, fakeStore(64))
    ).rejects.toThrow('Invalid video.')

    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('PENDING')
    expect(await prisma.coachTestimonial.count({ where: { videoMediaId: session.recordingMediaId } })).toBe(0)
  })

  it('does not finalize a non-complete egress', async () => {
    const { session } = await recorded(false)
    for (const status of [EgressStatus.EGRESS_ACTIVE, EgressStatus.EGRESS_FAILED, EgressStatus.EGRESS_ENDING]) {
      await finalizeRecording({ egressId: session.egressId, status }, fakeStore(1))
    }
    const media = await prisma.mediaObject.findUnique({ where: { id: session.recordingMediaId } })
    expect(media.status).toBe('PENDING')
    expect(await prisma.testimonial.count({ where: { videoMediaId: session.recordingMediaId } })).toBe(0)
  })

  it('ignores an egress id that matches no session', async () => {
    await expect(
      finalizeRecording({ egressId: 'eg_unknown', status: EgressStatus.EGRESS_COMPLETE }, fakeStore(1))
    ).resolves.toBeUndefined()
  })
})
