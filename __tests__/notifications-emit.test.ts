/**
 * @jest-environment node
 */
jest.mock('@/lib/notifications/notify', () => ({ notify: jest.fn(async () => undefined) }))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findMany: jest.fn() },
    conversation: { findUnique: jest.fn() },
    notification: { findMany: jest.fn() },
    coachProfile: { findUnique: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'
import {
  coachUserIdForProfile,
  notifyAdmins,
  notifyDirectMessage,
  notifyUser,
  notifyUsers,
} from '@/lib/notifications/emit'

const m = <T,>(fn: T) => fn as unknown as jest.Mock
const users = () => m(prisma.user.findMany)
const sent = () => m(notify).mock.calls.map((c) => c[0])

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('notifyUsers', () => {
  it('links each recipient into their own dashboard', async () => {
    users().mockResolvedValue([
      { id: 'coach', role: 'COACH' },
      { id: 'client', role: 'MEMBER' },
    ])
    await notifyUsers(['coach', 'client'], { category: 'bookings', title: 't', message: 'm', area: 'schedule' })
    expect(sent()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: 'coach', link: '/coach/provider-dashboard/schedule', category: 'bookings' }),
        expect.objectContaining({ userId: 'client', link: '/client/dashboard/my-coaches' }),
      ])
    )
  })

  it('never notifies the actor and de-duplicates recipients', async () => {
    users().mockImplementation(async ({ where }: any) => where.id.in.map((id: string) => ({ id, role: 'MEMBER' })))
    await notifyUsers(['a', 'b', 'b', 'actor'], { category: 'community', title: 't', message: 'm' }, { exclude: 'actor' })
    expect(users().mock.calls[0][0].where.id.in.sort()).toEqual(['a', 'b'])
    expect(sent().map((n) => n.userId).sort()).toEqual(['a', 'b'])
  })

  it('does no work when nobody is left to notify', async () => {
    await notifyUsers(['actor'], { category: 'chat', title: 't', message: 'm' }, { exclude: 'actor' })
    expect(users()).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('an explicit link wins over the area', async () => {
    users().mockResolvedValue([{ id: 'u', role: 'COACH' }])
    await notifyUser('u', { category: 'earnings', title: 't', message: 'm', area: 'earnings', link: '/meet-your-coach/x' })
    expect(sent()[0].link).toBe('/meet-your-coach/x')
  })

  it('passes severity through to notify', async () => {
    users().mockResolvedValue([{ id: 'u', role: 'COACH' }])
    await notifyUser('u', { category: 'bookings', severity: 'ACTION', title: 't', message: 'm' })
    expect(sent()[0].severity).toBe('ACTION')
  })

  it('never throws when the database fails', async () => {
    users().mockRejectedValue(new Error('down'))
    await expect(notifyUsers(['a'], { category: 'chat', title: 't', message: 'm' })).resolves.toBeUndefined()
  })

  it('ignores a missing user id', async () => {
    await notifyUser(null, { category: 'chat', title: 't', message: 'm' })
    expect(users()).not.toHaveBeenCalled()
  })
})

describe('notifyAdmins', () => {
  it('reaches only ADMIN and SUPER_ADMIN by default, in the admin category', async () => {
    users()
      .mockResolvedValueOnce([{ id: 'adm' }])
      .mockResolvedValueOnce([{ id: 'adm', role: 'ADMIN' }])
    await notifyAdmins({ title: 't', message: 'm', link: '/admin/promotions' })
    expect(users().mock.calls[0][0].where.role.in).toEqual(['ADMIN', 'SUPER_ADMIN'])
    expect(sent()[0]).toMatchObject({ userId: 'adm', category: 'admin', link: '/admin/promotions' })
  })

  it('includes STAFF for staff-worked queues and drops the actor', async () => {
    users()
      .mockResolvedValueOnce([{ id: 'staff' }, { id: 'me' }])
      .mockResolvedValueOnce([{ id: 'staff', role: 'STAFF' }])
    await notifyAdmins({ title: 't', message: 'm' }, { staff: true, exclude: 'me' })
    expect(users().mock.calls[0][0].where.role.in).toEqual(['STAFF', 'ADMIN', 'SUPER_ADMIN'])
    expect(users().mock.calls[1][0].where.id.in).toEqual(['staff'])
  })

  it('never throws', async () => {
    users().mockRejectedValue(new Error('down'))
    await expect(notifyAdmins({ title: 't', message: 'm' })).resolves.toBeUndefined()
  })
})

describe('notifyDirectMessage', () => {
  const convo = (groupId: string | null, ids: string[]) =>
    m(prisma.conversation.findUnique).mockResolvedValue({ groupId, participants: ids.map((userId) => ({ userId })) })

  it('tells the other person, without the message body, deep-linked to the conversation', async () => {
    convo(null, ['sender', 'coach'])
    m(prisma.notification.findMany).mockResolvedValue([])
    users().mockResolvedValue([{ id: 'coach', role: 'COACH' }])
    await notifyDirectMessage('c1', 'sender')
    expect(sent()).toHaveLength(1)
    expect(sent()[0]).toMatchObject({
      userId: 'coach',
      category: 'chat',
      link: '/coach/provider-dashboard/messages?conversation=c1',
    })
    expect(sent()[0].message).toBe('You have a new message waiting.')
  })

  it('coalesces: an unread notice for the same conversation suppresses another', async () => {
    convo(null, ['sender', 'friend'])
    m(prisma.notification.findMany).mockResolvedValue([{ userId: 'friend' }])
    await notifyDirectMessage('c1', 'sender')
    expect(notify).not.toHaveBeenCalled()
    const where = m(prisma.notification.findMany).mock.calls[0][0].where
    expect(where).toMatchObject({ category: 'chat', isRead: false, link: { contains: 'conversation=c1' } })
  })

  it('skips group conversations', async () => {
    convo('g1', ['sender', 'a', 'b'])
    await notifyDirectMessage('c1', 'sender')
    expect(prisma.notification.findMany).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('never notifies the sender and never throws', async () => {
    convo(null, ['sender'])
    await notifyDirectMessage('c1', 'sender')
    expect(notify).not.toHaveBeenCalled()
    m(prisma.conversation.findUnique).mockRejectedValue(new Error('down'))
    await expect(notifyDirectMessage('c1', 'sender')).resolves.toBeUndefined()
  })
})

describe('coachUserIdForProfile', () => {
  it('resolves the owner, or null on any failure', async () => {
    m(prisma.coachProfile.findUnique).mockResolvedValueOnce({ userId: 'coach' })
    await expect(coachUserIdForProfile('p')).resolves.toBe('coach')
    m(prisma.coachProfile.findUnique).mockRejectedValueOnce(new Error('down'))
    await expect(coachUserIdForProfile('p')).resolves.toBeNull()
  })
})
