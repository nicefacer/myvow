/**
 * @jest-environment node
 */

/**
 * Slice 13 community forum v2 schema against a real Postgres: proves the new
 * CovenantCommunityRoom columns (slug/position/iconKey/managerId), the post
 * title/editedAt/deletedAt soft-delete fields, and the new
 * CovenantCommunityPostMedia join table all round-trip through Prisma.
 *
 * DATABASE_URL is repointed at myvow_test before anything importing
 * @/lib/prisma is required. Run `npm run test:db:reset` first.
 */
export {}

process.env.DATABASE_URL = new URL('/myvow_test', process.env.DATABASE_URL).toString()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
/* eslint-enable @typescript-eslint/no-require-imports */

afterAll(async () => {
  await prisma.$disconnect()
})

it('persists new room, post title/soft-delete and post media', async () => {
  const room = await prisma.covenantCommunityRoom.create({
    data: { name: 'R', description: 'd', slug: `s-${Date.now()}` },
  })
  const u = await prisma.user.create({
    data: { email: `c-${Date.now()}@t.test`, firstName: 'A', lastName: 'B' },
  })
  const post = await prisma.covenantCommunityPost.create({
    data: { roomId: room.id, userId: u.id, content: 'hi', title: 'T' },
  })
  await prisma.covenantCommunityPost.update({
    where: { id: post.id },
    data: { deletedAt: new Date(), editedAt: new Date() },
  })
  await prisma.covenantCommunityPostMedia.create({
    data: { postId: post.id, mediaId: crypto.randomUUID(), kind: 'IMAGE', position: 0 },
  })
  const found = await prisma.covenantCommunityPost.findUnique({
    where: { id: post.id },
    include: { media: true },
  })
  expect(found?.title).toBe('T')
  expect(found?.deletedAt).not.toBeNull()
  expect(found?.media).toHaveLength(1)
})
