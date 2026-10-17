/**
 * @jest-environment node
 */
let session: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => session) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    notification: {
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      groupBy: jest.fn(async () => []),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
  },
}))

import { prisma } from '@/lib/prisma'
import { GET, PUT } from '@/app/api/notifications/route'

const n = prisma.notification as unknown as Record<string, jest.Mock>
const get = (qs = '') => GET(new Request(`http://localhost/api/notifications${qs}`) as any)
const put = (body: unknown) =>
  PUT(new Request('http://localhost/api/notifications', { method: 'PUT', body: JSON.stringify(body) }) as any)

beforeEach(() => {
  jest.clearAllMocks()
  session = { user: { id: 'me', email: 'me@example.invalid' } }
})

describe('GET /api/notifications (Slice 25b)', () => {
  it('requires a session', async () => {
    session = null
    expect((await get()).status).toBe(401)
  })

  it('scopes every query to the caller', async () => {
    await get('?unread=true&category=bookings&limit=5')
    expect(n.findMany.mock.calls[0][0]).toMatchObject({
      where: { userId: 'me', isRead: false, category: 'bookings' },
      take: 6,
    })
    for (const c of n.count.mock.calls) expect(c[0].where.userId).toBe('me')
    expect(n.groupBy.mock.calls[0][0].where.userId).toBe('me')
  })

  it('filters alerts to ACTION and URGENT', async () => {
    await get('?alerts=true')
    expect(n.findMany.mock.calls[0][0].where.severity).toEqual({ in: ['ACTION', 'URGENT'] })
  })

  it('rejects an unknown category or an oversized page', async () => {
    expect((await get('?category=nope')).status).toBe(400)
    expect((await get('?limit=500')).status).toBe(400)
  })

  it('returns counts and a cursor when there is another page', async () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({ id: `n${i}` }))
    n.findMany.mockResolvedValueOnce(rows)
    n.count.mockResolvedValueOnce(10).mockResolvedValueOnce(4).mockResolvedValueOnce(2)
    n.groupBy.mockResolvedValueOnce([{ category: 'chat', _count: { _all: 4 } }])
    const body = await (await get('?limit=2')).json()
    expect(body.notifications).toHaveLength(2)
    expect(body.nextCursor).toBe('n1')
    expect(body).toMatchObject({ total: 10, unreadCount: 4, alertCount: 2, unreadByCategory: { chat: 4 } })
  })
})

describe('PUT /api/notifications (Slice 25b)', () => {
  it('marks only the caller\'s own rows', async () => {
    await put({ notificationIds: ['a', 'b'] })
    expect(n.updateMany.mock.calls[0][0].where).toEqual({ id: { in: ['a', 'b'] }, userId: 'me' })
  })

  it('marks all, optionally within one category', async () => {
    await put({ markAllRead: true, category: 'store' })
    expect(n.updateMany.mock.calls[0][0].where).toEqual({ userId: 'me', isRead: false, category: 'store' })
  })

  it('rejects a malformed body', async () => {
    expect((await put({ notificationIds: [] })).status).toBe(400)
    expect((await put({ markAllRead: 'yes' })).status).toBe(400)
  })
})
