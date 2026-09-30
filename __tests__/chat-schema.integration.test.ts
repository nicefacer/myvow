/**
 * @jest-environment node
 */

/**
 * Slice 15b schema: group conversations (unique groupId), message kind +
 * attachment, and the user-level Block model, against a real Postgres.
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
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string) {
  const user = await prisma.user.create({
    data: { email: `chat-schema-${tag}-${run}@example.test`, firstName: 'Chat', lastName: tag, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

async function makeGroup(ownerId: string, tag: string) {
  const group = await prisma.group.create({
    data: { name: `Chat group ${tag}`, createdByUserId: ownerId, inviteCode: `chat-${tag}-${run}` },
    select: { id: true },
  })
  return group.id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('group conversation schema', () => {
  it('links one conversation per group and enforces uniqueness', async () => {
    const owner = await makeUser('owner')
    const groupId = await makeGroup(owner, 'a')
    const convo = await prisma.conversation.create({ data: { groupId } })
    expect(convo.groupId).toBe(groupId)
    await expect(prisma.conversation.create({ data: { groupId } })).rejects.toThrow()

    // 1:1 conversations carry no group, and several may coexist.
    await prisma.conversation.create({ data: {} })
    await prisma.conversation.create({ data: {} })

    const back = await prisma.group.findUnique({ where: { id: groupId }, select: { chatConversation: { select: { id: true } } } })
    expect(back?.chatConversation?.id).toBe(convo.id)
  })

  it('deletes the conversation when its group is deleted', async () => {
    const owner = await makeUser('owner2')
    const groupId = await makeGroup(owner, 'b')
    const convo = await prisma.conversation.create({ data: { groupId } })
    await prisma.group.delete({ where: { id: groupId } })
    expect(await prisma.conversation.findUnique({ where: { id: convo.id } })).toBeNull()
  })
})

describe('message kind and attachment', () => {
  it('defaults to a TEXT message and stores a VOICE message with an attachment id', async () => {
    const sender = await makeUser('sender')
    const convo = await prisma.conversation.create({ data: {} })
    const text = await prisma.message.create({ data: { conversationId: convo.id, senderId: sender, body: 'hi' } })
    expect(text.kind).toBe('TEXT')
    expect(text.attachmentMediaId).toBeNull()

    const voice = await prisma.message.create({
      data: { conversationId: convo.id, senderId: sender, kind: 'VOICE', attachmentMediaId: 'media-abc' },
    })
    expect(voice.kind).toBe('VOICE')
    expect(voice.attachmentMediaId).toBe('media-abc')
    expect(voice.body).toBe('')
  })
})

describe('Block', () => {
  it('stores a block and enforces one row per (blocker, blocked)', async () => {
    const a = await makeUser('blocker')
    const b = await makeUser('blocked')
    await prisma.block.create({ data: { blockerId: a, blockedId: b } })
    await expect(prisma.block.create({ data: { blockerId: a, blockedId: b } })).rejects.toThrow()
    // The reverse direction is a distinct row.
    await prisma.block.create({ data: { blockerId: b, blockedId: a } })
    const initiated = await prisma.user.findUnique({ where: { id: a }, select: { blocksInitiated: true, blocksReceived: true } })
    expect(initiated?.blocksInitiated).toHaveLength(1)
    expect(initiated?.blocksReceived).toHaveLength(1)
  })
})
