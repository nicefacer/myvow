/**
 * @jest-environment node
 */

/**
 * Slice 16b: the prayer-recording media purpose is readable only by the
 * circle's leader and members, only within 7 days of recordedAt; recordings
 * older than 30 days are purged from storage and the index. Real Postgres
 * (myvow_test).
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { canReadMedia, purgePrayerRecordings } = require('@/lib/storage/media-service') as typeof import('@/lib/storage/media-service')
const { checkUpload } = require('@/lib/storage/media-policy') as typeof import('@/lib/storage/media-policy')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const DAY = 24 * 60 * 60 * 1000

async function makeUser(tag: string) {
  const user = await prisma.user.create({
    data: { email: `prec-${tag}-${run}@example.test`, firstName: 'Prec', lastName: tag, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

async function makeWorld(tag: string, recordedAt: Date | null) {
  const leader = await makeUser(`${tag}-leader`)
  const member = await makeUser(`${tag}-member`)
  const outsider = await makeUser(`${tag}-outsider`)
  const owner = await makeUser(`${tag}-owner`)
  const circle = await prisma.prayerCircle.create({
    data: { name: `Circle ${tag} ${run}`, description: 'd', leaderUserId: leader },
  })
  await prisma.prayerCircleMembership.create({ data: { circleId: circle.id, userId: member } })
  const id = crypto.randomUUID()
  const media = await prisma.mediaObject.create({
    data: {
      id,
      ownerUserId: owner,
      purpose: 'prayer-recording',
      scopeId: circle.id,
      key: `prayer-recordings/${circle.id}/${id}.mp4`,
      contentType: 'video/mp4',
      sizeBytes: 4096,
      originalName: 'rec.mp4',
      status: 'READY' as never,
    },
  })
  const session = await prisma.prayerCircleSession.create({
    data: {
      circleId: circle.id,
      scheduledAt: new Date(),
      status: 'ENDED',
      recordRequested: true,
      egressId: `EG_${tag}`,
      recordingMediaId: media.id,
      recordedAt,
    },
  })
  const actor = (userId: string) => ({ userId, role: 'MEMBER' as const })
  return { media, session, leader: actor(leader), member: actor(member), outsider: actor(outsider) }
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('prayer-recording policy', () => {
  it('accepts video types up to 1 GB and rejects others', () => {
    expect(checkUpload({ purpose: 'prayer-recording', contentType: 'video/mp4', sizeBytes: 1000 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'prayer-recording', contentType: 'video/webm', sizeBytes: 1000 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'prayer-recording', contentType: 'image/png', sizeBytes: 1000 }).ok).toBe(false)
    expect(checkUpload({ purpose: 'prayer-recording', contentType: 'video/mp4', sizeBytes: 1024 * 1024 * 1024 + 1 }).ok).toBe(false)
  })
})

describe('canReadMedia for prayer-recording', () => {
  it('lets the leader and members read within 7 days, not outsiders or signed-out', async () => {
    const w = await makeWorld('fresh', new Date())
    expect(await canReadMedia(w.member, w.media)).toBe(true)
    expect(await canReadMedia(w.leader, w.media)).toBe(true)
    expect(await canReadMedia(w.outsider, w.media)).toBe(false)
    expect(await canReadMedia(null, w.media)).toBe(false)
  })

  it('closes the window after 7 days', async () => {
    const w = await makeWorld('old', new Date(Date.now() - 8 * DAY))
    expect(await canReadMedia(w.member, w.media)).toBe(false)
    expect(await canReadMedia(w.leader, w.media)).toBe(false)
  })

  it('is closed when the session has no recordedAt', async () => {
    const w = await makeWorld('norec', null)
    expect(await canReadMedia(w.member, w.media)).toBe(false)
    expect(await canReadMedia(w.leader, w.media)).toBe(false)
  })
})

describe('purgePrayerRecordings', () => {
  it('deletes recordings older than 30 days and keeps newer ones', async () => {
    const old = await makeWorld('purge-old', new Date(Date.now() - 31 * DAY))
    const keep = await makeWorld('purge-keep', new Date(Date.now() - 10 * DAY))
    const deleted: string[] = []
    const store = {
      delete: async (key: string) => {
        deleted.push(key)
      },
    } as unknown as import('@/lib/storage/object-store').ObjectStore

    const result = await purgePrayerRecordings(store)
    expect(result.removed).toBeGreaterThanOrEqual(1)

    expect(deleted).toContain(old.media.key)
    expect(deleted).not.toContain(keep.media.key)
    expect(await prisma.mediaObject.findUnique({ where: { id: old.media.id } })).toBeNull()
    const oldSession = await prisma.prayerCircleSession.findUnique({ where: { id: old.session.id } })
    expect(oldSession?.recordingMediaId).toBeNull()

    expect(await prisma.mediaObject.findUnique({ where: { id: keep.media.id } })).not.toBeNull()
    const keepSession = await prisma.prayerCircleSession.findUnique({ where: { id: keep.session.id } })
    expect(keepSession?.recordingMediaId).toBe(keep.media.id)
  })

  it('still clears the row when the storage delete fails', async () => {
    const w = await makeWorld('purge-fail', new Date(Date.now() - 40 * DAY))
    const store = {
      delete: async () => {
        throw new Error('boom')
      },
    } as unknown as import('@/lib/storage/object-store').ObjectStore
    await purgePrayerRecordings(store)
    expect(await prisma.mediaObject.findUnique({ where: { id: w.media.id } })).toBeNull()
  })
})
