/**
 * @jest-environment node
 */

/**
 * Task 6: titled posts, media attach, owner/manager edit + soft-delete,
 * against a real Postgres. Mocks the AI moderation agent (APPROVED) and
 * next-auth's getServerSession so the acting user can be switched with
 * asUser(). Covers: create with title sanitised + media attached; owner
 * edit sets editedAt + re-sanitises; owner soft-delete sets deletedAt and
 * drops the post from a room read; a stranger's edit/delete is refused
 * (404); a room manager can delete another member's post; media that
 * isn't the caller's own is refused.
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

jest.mock('@/lib/ai/agents', () => ({
  moderateCommunityContent: jest.fn(async () => ({ status: 'APPROVED' as const, reason: null })),
}))

let currentSession: { user: { email: string } } | null = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const actions = require('@/app/actions/covenant-community') as typeof import('@/app/actions/covenant-community')
const roomsLib = require('@/lib/community/rooms') as typeof import('@/lib/community/rooms')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let seq = 0

function asUser(email: string) {
  currentSession = { user: { email } }
}

async function makeUser(tag: string) {
  seq += 1
  const user = await prisma.user.create({
    data: { email: `cact-${tag}-${seq}-${run}@example.test`, firstName: 'U', lastName: tag, role: 'MEMBER' },
    select: { id: true, email: true },
  })
  return user
}

async function makeRoom(tag: string, over: Partial<{ managerId: string }> = {}) {
  seq += 1
  const room = await prisma.covenantCommunityRoom.create({
    data: {
      name: `Room ${tag}`,
      description: 'd',
      slug: `cact-${tag}-${seq}-${run}`,
      managerId: over.managerId ?? null,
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

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe<{ current_database: string }[]>('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('createCovenantCommunityPost (titled + media)', () => {
  it('sanitises content and title, and attaches verified media', async () => {
    const author = await makeUser('author')
    const room = await makeRoom('create')
    const media = await makeMedia(author.id, room)

    asUser(author.email)
    const { id } = await actions.createCovenantCommunityPost({
      roomId: room,
      content: 'hi <a href="http://x">link</a>',
      title: '  My <b>Title</b>  ',
      mediaIds: [media],
    })

    const created = await prisma.covenantCommunityPost.findUnique({
      where: { id },
      include: { media: true },
    })
    expect(created?.content).toBe('hi link')
    expect(created?.title).toBe('My Title')
    expect(created?.media).toHaveLength(1)
    expect(created?.media[0]).toMatchObject({ mediaId: media, kind: 'IMAGE', position: 0 })
  })

  it('refuses media that is not the caller\'s own', async () => {
    const author = await makeUser('mediaauthor')
    const stranger = await makeUser('mediastranger')
    const room = await makeRoom('mediarefuse')
    const media = await makeMedia(stranger.id, room)

    asUser(author.email)
    await expect(
      actions.createCovenantCommunityPost({ roomId: room, content: 'hi', mediaIds: [media] })
    ).rejects.toMatchObject({ status: 404 })

    const posts = await prisma.covenantCommunityPost.findMany({ where: { roomId: room } })
    expect(posts).toHaveLength(0)
  })
})

describe('editCommunityPost', () => {
  it('owner edit sets editedAt and re-sanitises; a stranger is refused', async () => {
    const author = await makeUser('editauthor')
    const stranger = await makeUser('editstranger')
    const room = await makeRoom('edit')

    asUser(author.email)
    const { id } = await actions.createCovenantCommunityPost({ roomId: room, content: 'original' })

    asUser(stranger.email)
    await expect(actions.editCommunityPost(id, { content: 'hijacked' })).rejects.toMatchObject({ status: 404 })

    asUser(author.email)
    await actions.editCommunityPost(id, { content: 'edited <i>text</i>', title: 'New Title' })

    const updated = await prisma.covenantCommunityPost.findUnique({ where: { id } })
    expect(updated?.content).toBe('edited text')
    expect(updated?.title).toBe('New Title')
    expect(updated?.editedAt).not.toBeNull()
  })

  it('replaces the media set when mediaIds is provided', async () => {
    const author = await makeUser('editmedia')
    const room = await makeRoom('editmedia')
    const media1 = await makeMedia(author.id, room)
    const media2 = await makeMedia(author.id, room)

    asUser(author.email)
    const { id } = await actions.createCovenantCommunityPost({ roomId: room, content: 'x', mediaIds: [media1] })

    await actions.editCommunityPost(id, { mediaIds: [media2] })

    const rows = await prisma.covenantCommunityPostMedia.findMany({ where: { postId: id } })
    expect(rows).toHaveLength(1)
    expect(rows[0].mediaId).toBe(media2)
  })
})

describe('deleteCommunityPost', () => {
  it('owner soft-delete sets deletedAt and drops it from a room read; a stranger is refused', async () => {
    const author = await makeUser('delauthor')
    const stranger = await makeUser('delstranger')
    const room = await makeRoom('delete')

    asUser(author.email)
    const { id } = await actions.createCovenantCommunityPost({ roomId: room, content: 'to be deleted' })

    asUser(stranger.email)
    await expect(actions.deleteCommunityPost(id)).rejects.toMatchObject({ status: 404 })

    asUser(author.email)
    await actions.deleteCommunityPost(id)

    const deleted = await prisma.covenantCommunityPost.findUnique({ where: { id } })
    expect(deleted?.deletedAt).not.toBeNull()

    const roomRead = await prisma.covenantCommunityPost.findMany({ where: { roomId: room, deletedAt: null } })
    expect(roomRead.find((p) => p.id === id)).toBeUndefined()

    // Deleting again (already gone) is refused too.
    await expect(actions.deleteCommunityPost(id)).rejects.toMatchObject({ status: 404 })
  })

  it('a room manager can delete another member\'s post', async () => {
    const manager = await makeUser('manager')
    const member = await makeUser('member')
    const room = await makeRoom('manage', { managerId: manager.id })

    asUser(member.email)
    const { id } = await actions.createCovenantCommunityPost({ roomId: room, content: 'member post' })

    asUser(manager.email)
    await actions.deleteCommunityPost(id)

    const deleted = await prisma.covenantCommunityPost.findUnique({ where: { id } })
    expect(deleted?.deletedAt).not.toBeNull()
  })

  it('a plain member of a different room (not manager, not owner) is refused', async () => {
    const owner = await makeUser('notmanaged-owner')
    const other = await makeUser('notmanaged-other')
    const room = await makeRoom('notmanaged')

    asUser(owner.email)
    const { id } = await actions.createCovenantCommunityPost({ roomId: room, content: 'x' })

    asUser(other.email)
    await expect(actions.deleteCommunityPost(id)).rejects.toMatchObject({ status: 404 })
  })
})

describe('room ban enforcement', () => {
  it('a banned member cannot create a post in that room, but can post in a different room', async () => {
    const banner = await makeUser('ban-mgr')
    const member = await makeUser('ban-member')
    const roomA = await makeRoom('banA', { managerId: banner.id })
    const roomB = await makeRoom('banB')

    await roomsLib.banFromRoom(roomA, member.id, banner.id, 'policy')

    asUser(member.email)
    await expect(
      actions.createCovenantCommunityPost({ roomId: roomA, content: 'trying to sneak in' })
    ).rejects.toMatchObject({ status: 404 })

    const postsInA = await prisma.covenantCommunityPost.findMany({ where: { roomId: roomA } })
    expect(postsInA).toHaveLength(0)

    // Not banned from room B -- posting there still works.
    const { id } = await actions.createCovenantCommunityPost({ roomId: roomB, content: 'hi from B' })
    expect(id).toBeTruthy()
  })

  it('a non-banned member can still post; a banned member cannot comment on a post in that room', async () => {
    const banner = await makeUser('ban-mgr2')
    const author = await makeUser('ban-author')
    const banned = await makeUser('ban-commenter')
    const nonBanned = await makeUser('ban-other')
    const room = await makeRoom('banC', { managerId: banner.id })

    asUser(author.email)
    const { id: postId } = await actions.createCovenantCommunityPost({ roomId: room, content: 'original' })

    await roomsLib.banFromRoom(room, banned.id, banner.id)

    asUser(banned.email)
    await expect(
      actions.createCovenantCommunityComment('hijack reply', postId)
    ).rejects.toMatchObject({ status: 404 })

    const commentsAfterBanned = await prisma.covenantCommunityComment.findMany({ where: { postId } })
    expect(commentsAfterBanned).toHaveLength(0)

    asUser(nonBanned.email)
    await actions.createCovenantCommunityComment('a fine reply', postId)

    const commentsAfterOther = await prisma.covenantCommunityComment.findMany({ where: { postId } })
    expect(commentsAfterOther).toHaveLength(1)
    expect(commentsAfterOther[0].content).toBe('a fine reply')
  })
})

describe('editCommunityComment / deleteCommunityComment', () => {
  it('owner edit sanitises and sets editedAt; stranger refused; manager can delete', async () => {
    const manager = await makeUser('cmt-manager')
    const author = await makeUser('cmt-author')
    const stranger = await makeUser('cmt-stranger')
    const room = await makeRoom('comments', { managerId: manager.id })

    asUser(author.email)
    const { id: postId } = await actions.createCovenantCommunityPost({ roomId: room, content: 'post' })
    const comment = await prisma.covenantCommunityComment.create({
      data: { content: 'hello', postId, userId: author.id },
    })

    asUser(stranger.email)
    await expect(actions.editCommunityComment(comment.id, 'hijacked')).rejects.toMatchObject({ status: 404 })
    await expect(actions.deleteCommunityComment(comment.id)).rejects.toMatchObject({ status: 404 })

    asUser(author.email)
    await actions.editCommunityComment(comment.id, 'edited <b>comment</b>')
    const edited = await prisma.covenantCommunityComment.findUnique({ where: { id: comment.id } })
    expect(edited?.content).toBe('edited comment')
    expect(edited?.editedAt).not.toBeNull()

    asUser(manager.email)
    await actions.deleteCommunityComment(comment.id)
    const deleted = await prisma.covenantCommunityComment.findUnique({ where: { id: comment.id } })
    expect(deleted?.deletedAt).not.toBeNull()
  })
})
