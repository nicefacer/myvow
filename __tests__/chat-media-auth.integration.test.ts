/**
 * @jest-environment node
 */

/**
 * assertChatMedia() and the conversation-scope upload/read gates, against a
 * real Postgres. DATABASE_URL is repointed at myvow_test before requiring
 * @/lib/prisma. Run `npm run test:db:reset` first.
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
const { assertChatMedia } = require('@/lib/chat/media') as typeof import('@/lib/chat/media')
const { createUpload, canReadMedia } = require('@/lib/storage/media-service') as typeof import('@/lib/storage/media-service')
/* eslint-enable @typescript-eslint/no-require-imports */

import { randomUUID } from 'crypto'
import type { ObjectStore } from '@/lib/storage/object-store'

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const fakeStore: ObjectStore = {
  presignPut: async () => 'https://store/put?sig',
  presignGet: async () => 'https://store/get?sig',
  head: async () => null,
  getBytes: async () => new Uint8Array(),
  putBytes: async () => undefined,
  delete: async () => undefined,
}

async function makeUser(tag: string) {
  const user = await prisma.user.create({
    data: { email: `chat-media-${tag}-${run}@example.test`, firstName: 'Chat', lastName: tag, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

async function makeMedia(ownerUserId: string, scopeId: string, over: Partial<{ purpose: string; status: 'READY' | 'PENDING' }> = {}) {
  const id = randomUUID()
  await prisma.mediaObject.create({
    data: {
      id,
      ownerUserId,
      purpose: over.purpose ?? 'chat-audio',
      scopeId,
      key: `chat-audio/${scopeId}/${id}.webm`,
      contentType: 'audio/webm',
      sizeBytes: 10,
      originalName: 'voice.webm',
      status: over.status ?? 'READY',
    },
  })
  return id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('chat media guards', () => {
  let member: string
  let outsider: string
  let convoId: string
  let otherConvoId: string

  beforeAll(async () => {
    member = await makeUser('member')
    outsider = await makeUser('outsider')
    const convo = await prisma.conversation.create({ data: { participants: { create: [{ userId: member }] } } })
    convoId = convo.id
    otherConvoId = (await prisma.conversation.create({ data: {} })).id
  })

  it('maps chat purposes to a kind', async () => {
    expect(await assertChatMedia(prisma, convoId, member, await makeMedia(member, convoId, { purpose: 'chat-audio' }))).toBe('AUDIO')
    expect(await assertChatMedia(prisma, convoId, member, await makeMedia(member, convoId, { purpose: 'chat-image' }))).toBe('IMAGE')
    expect(await assertChatMedia(prisma, convoId, member, await makeMedia(member, convoId, { purpose: 'chat-video' }))).toBe('VIDEO')
  })

  it('rejects with 404 for wrong owner, wrong conversation, not READY, wrong purpose, missing', async () => {
    const cases = [
      await makeMedia(outsider, convoId),
      await makeMedia(member, otherConvoId),
      await makeMedia(member, convoId, { status: 'PENDING' }),
      await makeMedia(member, convoId, { purpose: 'community-image' }),
      randomUUID(),
    ]
    for (const mediaId of cases) {
      await expect(assertChatMedia(prisma, convoId, member, mediaId)).rejects.toMatchObject({ status: 404 })
    }
  })

  it('lets only a participant upload to a conversation', async () => {
    const input = { purpose: 'chat-audio' as const, scopeId: convoId, contentType: 'audio/webm', sizeBytes: 100, originalName: 'v.webm' }
    await expect(createUpload({ userId: member } as any, input, fakeStore)).resolves.toHaveProperty('mediaId')
    await expect(createUpload({ userId: outsider } as any, input, fakeStore)).rejects.toMatchObject({ status: 404 })
  })

  it('lets a participant, but not an outsider, read chat media', async () => {
    const owner = await makeUser('owner')
    const mediaId = await makeMedia(owner, convoId)
    const media = { id: mediaId, ownerUserId: owner, purpose: 'chat-audio', scopeId: convoId, status: 'READY' }
    expect(await canReadMedia({ userId: member } as any, media)).toBe(true)
    expect(await canReadMedia({ userId: outsider } as any, media)).toBe(false)
    expect(await canReadMedia(null, media)).toBe(false)
  })
})
