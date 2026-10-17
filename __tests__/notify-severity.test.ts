/**
 * @jest-environment node
 */
jest.mock('@/lib/prisma', () => ({
  prisma: {
    notification: { create: jest.fn(async () => ({})) },
    notificationPreference: { findUnique: jest.fn(async () => ({ email: false, push: false })) },
    pushSubscription: { findMany: jest.fn(async () => []) },
  },
}))
jest.mock('@/lib/identity', () => ({ getIdentity: jest.fn() }))
jest.mock('@/lib/email', () => ({ sendNotificationEmail: jest.fn() }))
jest.mock('@/lib/notifications/webpush', () => ({ isPushConfigured: () => false, sendPush: jest.fn() }))

import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'

const created = () => (prisma.notification.create as unknown as jest.Mock).mock.calls.map((c) => c[0].data)

beforeEach(() => jest.clearAllMocks())

describe('notify severity (Slice 25b)', () => {
  it('stores INFO when no severity is given', async () => {
    await notify({ userId: 'u', category: 'chat', title: 't', message: 'm' })
    expect(created()[0]).toMatchObject({ userId: 'u', category: 'chat', type: 'chat', severity: 'INFO' })
  })

  it('stores ACTION and URGENT as given', async () => {
    await notify({ userId: 'u', category: 'bookings', severity: 'ACTION', title: 't', message: 'm' })
    await notify({ userId: 'u', category: 'admin', severity: 'URGENT', title: 't', message: 'm' })
    expect(created().map((d) => d.severity)).toEqual(['ACTION', 'URGENT'])
  })

  it('coerces an unknown severity to INFO rather than storing garbage', async () => {
    await notify({ userId: 'u', category: 'chat', severity: 'LOUD' as never, title: 't', message: 'm' })
    expect(created()[0].severity).toBe('INFO')
  })
})
