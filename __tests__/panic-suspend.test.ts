import { suspendConversations } from '@/lib/panic'

jest.mock('@/lib/prisma', () => ({
  prisma: { aiConversation: { updateMany: jest.fn() } },
}))
import { prisma } from '@/lib/prisma'

const updateMany = () => prisma.aiConversation.updateMany as jest.Mock
const lastCall = () => updateMany().mock.calls[0][0]

beforeEach(() => {
  jest.clearAllMocks()
  updateMany().mockResolvedValue({ count: 1 })
})

describe('suspendConversations', () => {
  it('marks conversations suspended', async () => {
    await suspendConversations('user-1', undefined)
    expect(lastCall().data.status).toBe('SUSPENDED_BY_USER')
  })

  it('stamps when the suspension happened', async () => {
    await suspendConversations('user-1', undefined)
    expect(lastCall().data.suspendedAt).toBeInstanceOf(Date)
  })

  it('suspends every active thread when no id is given', async () => {
    await suspendConversations('user-1', undefined)
    expect(lastCall().where).toMatchObject({ userId: 'user-1', status: 'ACTIVE' })
    expect(lastCall().where.id).toBeUndefined()
  })

  it('narrows to one conversation when an id is given', async () => {
    await suspendConversations('user-1', 'conv-9')
    expect(lastCall().where).toMatchObject({ userId: 'user-1', id: 'conv-9' })
  })

  // The important one. An id-only update would let anyone suspend anyone
  // else's thread by guessing a cuid.
  it('never issues an update without a userId in the where clause', async () => {
    await suspendConversations('user-1', 'conv-9')
    expect(Object.keys(lastCall().where)).toContain('userId')
  })

  it('returns how many threads were suspended', async () => {
    updateMany().mockResolvedValue({ count: 3 })
    expect(await suspendConversations('user-1', undefined)).toBe(3)
  })
})
