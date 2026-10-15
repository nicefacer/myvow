/** @jest-environment node */
export {}
process.env.DATABASE_URL = new URL('/myvow_test', process.env.DATABASE_URL).toString()
/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const rooms = require('@/lib/community/rooms') as typeof import('@/lib/community/rooms')
const { seedDefaultCommunityRooms } = require('@/lib/community/seed-rooms') as typeof import('@/lib/community/seed-rooms')
/* eslint-enable @typescript-eslint/no-require-imports */
const run = `${Date.now()}`

it('creates, assigns a manager, deactivates, and bans', async () => {
  const mgr = await prisma.user.create({ data: { email: `mgr-${run}@t.test`, firstName: 'M', lastName: 'G' } })
  const room = await rooms.createRoom({ name: `Healing ${run}`, description: 'd', managerId: mgr.id })
  expect(room.managerId).toBe(mgr.id)
  const active = await rooms.listRooms()
  expect(active.find((r) => r.id === room.id)).toBeTruthy()
  await rooms.updateRoom(room.id, { activeStatus: false })
  expect((await rooms.listRooms()).find((r) => r.id === room.id)).toBeFalsy()
  expect((await rooms.listRooms({ includeInactive: true })).find((r) => r.id === room.id)).toBeTruthy()
  const member = await prisma.user.create({ data: { email: `mem-${run}@t.test`, firstName: 'A', lastName: 'B' } })
  await rooms.banFromRoom(room.id, member.id, mgr.id, 'policy')
  expect(await rooms.isBanned(room.id, member.id)).toBe(true)
  await rooms.unbanFromRoom(room.id, member.id)
  expect(await rooms.isBanned(room.id, member.id)).toBe(false)
})

it('seeds the four default rooms idempotently', async () => {
  await seedDefaultCommunityRooms(prisma)
  await seedDefaultCommunityRooms(prisma)
  const defaultRooms = await prisma.covenantCommunityRoom.findMany({ where: { slug: { startsWith: 'default-' } } })
  expect(defaultRooms).toHaveLength(4)
  expect(defaultRooms.map((r) => r.name).sort()).toEqual([
    'Healing From a Strange Woman',
    'Healing from Divorce',
    'My Husband Is Cheating',
    'There Shall Be None Barren',
  ])
})

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})
