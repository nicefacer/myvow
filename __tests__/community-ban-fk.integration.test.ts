/** @jest-environment node */
export {}
process.env.DATABASE_URL = new URL('/myvow_test', process.env.DATABASE_URL).toString()
/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
/* eslint-enable @typescript-eslint/no-require-imports */
const run = `${Date.now()}`

it('bannedBy resolves the banning admin, and SetNull preserves the ban when that admin is deleted', async () => {
  const admin = await prisma.user.create({ data: { email: `admin-${run}@t.test`, firstName: 'A', lastName: 'D' } })
  const member = await prisma.user.create({ data: { email: `member-${run}@t.test`, firstName: 'M', lastName: 'E' } })
  const room = await prisma.covenantCommunityRoom.create({
    data: { name: `FK Room ${run}`, description: 'd' },
  })

  const ban = await prisma.covenantCommunityRoomBan.create({
    data: { roomId: room.id, userId: member.id, bannedById: admin.id, reason: 'policy' },
  })
  expect(ban.bannedById).toBe(admin.id)

  const withBanner = await prisma.covenantCommunityRoomBan.findUniqueOrThrow({
    where: { id: ban.id },
    include: { bannedBy: true },
  })
  expect(withBanner.bannedBy?.id).toBe(admin.id)

  await prisma.user.delete({ where: { id: admin.id } })

  const survived = await prisma.covenantCommunityRoomBan.findUniqueOrThrow({ where: { id: ban.id } })
  expect(survived.bannedById).toBeNull()
  expect(survived.userId).toBe(member.id)
})

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})
