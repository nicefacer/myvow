/**
 * @jest-environment node
 */

/**
 * Direct coverage for the community media fail-closed auth branches, against
 * a real Postgres:
 *
 *  - assertCommunityMedia() (src/lib/community/media.ts): the guard used
 *    when attaching a MediaObject to a community post. Every rejection path
 *    (wrong owner, not READY, wrong room, wrong purpose, missing row) must
 *    answer 404, and the two accepted purposes must resolve to their kind.
 *
 *  - the community-room UPLOAD gate inside assertCanUploadTo()
 *    (src/lib/storage/media-service.ts, not exported on its own): reached
 *    through createUpload(), its only exported entry point, with a fake
 *    ObjectStore passed in explicitly so objectStore() (which reads
 *    OBJECT_STORE_* env and would need real credentials) is never called.
 *    createUpload does checkUpload() first, then assertCanUploadTo(), then
 *    the store -- passing a valid community-image upload means the room/ban
 *    gate runs against real rows before the fake store's presignPut() is
 *    reached.
 *
 * DATABASE_URL is repointed at myvow_test before anything importing
 * @/lib/prisma is required. Run `npm run test:db:reset` first.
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
const { assertCommunityMedia } = require('@/lib/community/media') as typeof import('@/lib/community/media')
const { createUpload, MediaError } = require('@/lib/storage/media-service') as typeof import('@/lib/storage/media-service')
/* eslint-enable @typescript-eslint/no-require-imports */

import type { ObjectStore } from '@/lib/storage/object-store'

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

function fakeStore(): ObjectStore {
  return {
    presignPut: async () => 'https://store/put?sig',
    presignGet: async () => 'https://store/get?sig',
    head: async () => null,
    getBytes: async () => new Uint8Array(),
    putBytes: async () => undefined,
    delete: async () => undefined,
  }
}

async function makeUser(tag: string) {
  const user = await prisma.user.create({
    data: { email: `media-auth-${tag}-${run}@example.test`, firstName: 'Med', lastName: tag, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

async function makeRoom(tag: string, over: Partial<{ activeStatus: boolean }> = {}) {
  const room = await prisma.covenantCommunityRoom.create({
    data: {
      name: `Room ${tag}`,
      description: 'd',
      slug: `media-auth-${tag}-${run}`,
      activeStatus: over.activeStatus ?? true,
    },
    select: { id: true },
  })
  return room.id
}

async function makeMedia(
  ownerUserId: string,
  roomId: string,
  over: Partial<{ purpose: string; status: string; scopeId: string }> = {}
) {
  const media = await prisma.mediaObject.create({
    data: {
      id: crypto.randomUUID(),
      ownerUserId,
      purpose: over.purpose ?? 'community-image',
      scopeId: (over.scopeId ?? roomId).toLowerCase(),
      key: `community-images/${roomId.toLowerCase()}/${crypto.randomUUID()}.jpg`,
      contentType: 'image/jpeg',
      sizeBytes: 1024,
      originalName: 'photo.jpg',
      status: (over.status ?? 'READY') as never,
    },
    select: { id: true },
  })
  return media.id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('assertCommunityMedia', () => {
  it('resolves the caller-owned, READY, community-image of this room to IMAGE', async () => {
    const owner = await makeUser('img-owner')
    const room = await makeRoom('img')
    const mediaId = await makeMedia(owner, room, { purpose: 'community-image' })
    await expect(assertCommunityMedia(prisma, room, owner, mediaId)).resolves.toBe('IMAGE')
  })

  it('resolves the caller-owned, READY, community-video of this room to VIDEO', async () => {
    const owner = await makeUser('vid-owner')
    const room = await makeRoom('vid')
    const mediaId = await makeMedia(owner, room, { purpose: 'community-video' })
    await expect(assertCommunityMedia(prisma, room, owner, mediaId)).resolves.toBe('VIDEO')
  })

  it('rejects media owned by a different user', async () => {
    const owner = await makeUser('other-owner')
    const stranger = await makeUser('other-stranger')
    const room = await makeRoom('other-owner-room')
    const mediaId = await makeMedia(owner, room)
    await expect(assertCommunityMedia(prisma, room, stranger, mediaId)).rejects.toMatchObject({ status: 404 })
  })

  it('rejects media that is not READY', async () => {
    const owner = await makeUser('pending-owner')
    const room = await makeRoom('pending-room')
    const mediaId = await makeMedia(owner, room, { status: 'PENDING' })
    await expect(assertCommunityMedia(prisma, room, owner, mediaId)).rejects.toMatchObject({ status: 404 })
  })

  it('rejects media uploaded for a different room', async () => {
    const owner = await makeUser('wrongroom-owner')
    const room = await makeRoom('wrongroom-a')
    const otherRoom = await makeRoom('wrongroom-b')
    const mediaId = await makeMedia(owner, otherRoom)
    await expect(assertCommunityMedia(prisma, room, owner, mediaId)).rejects.toMatchObject({ status: 404 })
  })

  it('rejects a non-community purpose', async () => {
    const owner = await makeUser('purpose-owner')
    const room = await makeRoom('purpose-room')
    const mediaId = await makeMedia(owner, room, { purpose: 'course-image' })
    await expect(assertCommunityMedia(prisma, room, owner, mediaId)).rejects.toMatchObject({ status: 404 })
  })

  it('rejects a mediaId that does not exist', async () => {
    const owner = await makeUser('missing-owner')
    const room = await makeRoom('missing-room')
    await expect(assertCommunityMedia(prisma, room, owner, crypto.randomUUID())).rejects.toMatchObject({ status: 404 })
  })
})

describe('community-room upload gate (via createUpload, real store never touched)', () => {
  const upload = (userId: string, roomId: string) =>
    createUpload(
      { userId, role: 'MEMBER' },
      { purpose: 'community-image', scopeId: roomId, contentType: 'image/jpeg', sizeBytes: 1024, originalName: 'photo.jpg' },
      fakeStore()
    )

  it('allows a non-banned caller to upload to an active room', async () => {
    const user = await makeUser('gate-ok')
    const room = await makeRoom('gate-ok')
    const res = await upload(user, room)
    expect(res.mediaId).toBeTruthy()
    const stored = await prisma.mediaObject.findUnique({ where: { id: res.mediaId }, select: { scopeId: true, ownerUserId: true } })
    expect(stored).toMatchObject({ scopeId: room.toLowerCase(), ownerUserId: user })
  })

  it('refuses an inactive room', async () => {
    const user = await makeUser('gate-inactive')
    const room = await makeRoom('gate-inactive', { activeStatus: false })
    await expect(upload(user, room)).rejects.toBeInstanceOf(MediaError)
    await expect(upload(user, room)).rejects.toMatchObject({ status: 404 })
  })

  it('refuses a banned caller', async () => {
    const user = await makeUser('gate-banned')
    const admin = await makeUser('gate-banned-admin')
    const room = await makeRoom('gate-banned')
    await prisma.covenantCommunityRoomBan.create({
      data: { roomId: room, userId: user, bannedById: admin, reason: 'test' },
    })
    await expect(upload(user, room)).rejects.toBeInstanceOf(MediaError)
    await expect(upload(user, room)).rejects.toMatchObject({ status: 404 })
  })
})
