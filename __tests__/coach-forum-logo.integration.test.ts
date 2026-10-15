/**
 * @jest-environment node
 */

/**
 * Coach forum logo against a real Postgres: the coach-forum-logo media purpose
 * (upload gate + read gate) and the POST/DELETE /api/coach/forum/logo endpoint
 * that attaches / clears CoachForum.logoMediaId. A fake ObjectStore is passed
 * explicitly so the real store is never touched.
 *
 * Run `npm run test:db:reset` first.
 */
export {}

// Derived from the ambient DATABASE_URL, as every other integration suite
// does, rather than hardcoded.
//
// This line used to pin host, port, user and password:
//
//   postgresql://postgres:postgres@localhost:5433/myvow_test
//
// Port 5433 is one developer's local Postgres. Anywhere else -- CI's service
// container on 5432 included -- these suites failed every run with
// "Can't reach database server at localhost:5433", which is not a flake and
// would have kept CI red permanently.
const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/ai/agents', () => ({
  moderateCommunityContent: jest.fn(async () => ({ status: 'APPROVED' as const, reason: null })),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const access = require('@/lib/coach-forum/access') as typeof import('@/lib/coach-forum/access')
const media = require('@/lib/storage/media-service') as typeof import('@/lib/storage/media-service')
const logoRoute = require('@/app/api/coach/forum/logo/route') as typeof import('@/app/api/coach/forum/logo/route')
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

async function makeCoach(tag: string) {
  const user = await prisma.user.create({
    data: { email: `flogo-coach-${tag}-${run}@example.test`, firstName: 'C', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  await prisma.coachProfile.create({
    data: { userId: user.id, handle: `flogo-${tag}-${run}`, displayName: `Coach ${tag}`, title: 'T', about: 'a' },
  })
  const forum = (await access.ownerForumFor(user.id))!
  return { userId: user.id, forumId: forum.id }
}

async function makeMember(tag: string) {
  const user = await prisma.user.create({
    data: { email: `flogo-member-${tag}-${run}@example.test`, firstName: 'M', lastName: tag, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

async function uploadLogo(userId: string, forumId: string) {
  return media.createUpload(
    { userId, role: 'COACH' },
    { purpose: 'coach-forum-logo', scopeId: forumId, contentType: 'image/png', sizeBytes: 2048, originalName: 'logo.png' },
    fakeStore()
  )
}

function postReq(body: unknown): Request {
  return new Request('http://coach.localhost/api/coach/forum/logo', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('coach-forum-logo upload gate', () => {
  it('lets the owning coach upload to their own forum id', async () => {
    const coach = await makeCoach('own')
    const res = await uploadLogo(coach.userId, coach.forumId)
    expect(res.mediaId).toBeTruthy()
    const stored = await prisma.mediaObject.findUniqueOrThrow({ where: { id: res.mediaId } })
    expect(stored).toMatchObject({ purpose: 'coach-forum-logo', scopeId: coach.forumId.toLowerCase(), ownerUserId: coach.userId })
    expect(stored.key.startsWith('coach-forum-logos/')).toBe(true)
  })

  it('refuses a different coach uploading to that forum id with 404', async () => {
    const owner = await makeCoach('victim')
    const other = await makeCoach('other')
    await expect(uploadLogo(other.userId, owner.forumId)).rejects.toBeInstanceOf(media.MediaError)
    await expect(uploadLogo(other.userId, owner.forumId)).rejects.toMatchObject({ status: 404 })
  })

  it('refuses a nonexistent forum id with 404', async () => {
    const coach = await makeCoach('ghost')
    await expect(uploadLogo(coach.userId, 'cnonexistentforum0000000000')).rejects.toMatchObject({ status: 404 })
  })
})

describe('coach-forum-logo read gate', () => {
  it('is readable by a signed-in viewer but not signed-out, once READY', async () => {
    const coach = await makeCoach('read')
    const viewer = await makeMember('read')
    const { mediaId } = await uploadLogo(coach.userId, coach.forumId)
    const row = await prisma.mediaObject.update({ where: { id: mediaId }, data: { status: 'READY' } })
    await expect(media.canReadMedia({ userId: viewer, role: 'MEMBER' }, row)).resolves.toBe(true)
    await expect(media.canReadMedia(null, row)).resolves.toBe(false)
  })

  it('is not readable while still PENDING (non-owner)', async () => {
    const coach = await makeCoach('pend')
    const viewer = await makeMember('pend')
    const { mediaId } = await uploadLogo(coach.userId, coach.forumId)
    const row = await prisma.mediaObject.findUniqueOrThrow({ where: { id: mediaId } })
    await expect(media.canReadMedia({ userId: viewer, role: 'MEMBER' }, row)).resolves.toBe(false)
  })
})

describe('POST/DELETE /api/coach/forum/logo', () => {
  it('attaches a READY logo to the owner forum and clears it on DELETE', async () => {
    const coach = await makeCoach('attach')
    const { mediaId } = await uploadLogo(coach.userId, coach.forumId)
    await prisma.mediaObject.update({ where: { id: mediaId }, data: { status: 'READY' } })
    getServerSession.mockResolvedValue({ user: { id: coach.userId } })

    const res = await logoRoute.POST(postReq({ mediaObjectId: mediaId }))
    expect(res.status).toBe(200)
    expect((await prisma.coachForum.findUniqueOrThrow({ where: { id: coach.forumId } })).logoMediaId).toBe(mediaId)

    const del = await logoRoute.DELETE()
    expect(del.status).toBe(200)
    expect((await prisma.coachForum.findUniqueOrThrow({ where: { id: coach.forumId } })).logoMediaId).toBeNull()
  })

  it('refuses a PENDING upload', async () => {
    const coach = await makeCoach('pending')
    const { mediaId } = await uploadLogo(coach.userId, coach.forumId)
    getServerSession.mockResolvedValue({ user: { id: coach.userId } })
    const res = await logoRoute.POST(postReq({ mediaObjectId: mediaId }))
    expect(res.status).toBe(404)
    expect((await prisma.coachForum.findUniqueOrThrow({ where: { id: coach.forumId } })).logoMediaId).toBeNull()
  })

  it('refuses media of a different purpose or another forum', async () => {
    const coach = await makeCoach('wrong')
    const other = await makeCoach('wrong2')
    const foreign = await uploadLogo(other.userId, other.forumId)
    await prisma.mediaObject.update({ where: { id: foreign.mediaId }, data: { status: 'READY' } })
    getServerSession.mockResolvedValue({ user: { id: coach.userId } })
    expect((await logoRoute.POST(postReq({ mediaObjectId: foreign.mediaId }))).status).toBe(404)

    const wrongPurpose = await prisma.mediaObject.create({
      data: {
        id: crypto.randomUUID(),
        ownerUserId: coach.userId,
        purpose: 'blog-ai-image',
        scopeId: coach.forumId.toLowerCase(),
        key: `blog-images/${coach.forumId.toLowerCase()}/${crypto.randomUUID()}.png`,
        contentType: 'image/png',
        sizeBytes: 10,
        originalName: 'x.png',
        status: 'READY',
      },
      select: { id: true },
    })
    expect((await logoRoute.POST(postReq({ mediaObjectId: wrongPurpose.id }))).status).toBe(404)
  })

  it('rejects a non-coach with 403', async () => {
    const member = await makeMember('notcoach')
    getServerSession.mockResolvedValue({ user: { id: member } })
    const res = await logoRoute.POST(postReq({ mediaObjectId: crypto.randomUUID() }))
    expect([401, 403]).toContain(res.status)
  })
})
