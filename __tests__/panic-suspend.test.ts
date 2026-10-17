import {
  suspendConversations,
  lockConversationForSafety,
  unlockConversations,
  reopenAfterStepUp,
} from '@/lib/panic'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    aiConversation: { updateMany: jest.fn() },
    user: { updateMany: jest.fn(), findUnique: jest.fn() },
  },
}))
import { prisma } from '@/lib/prisma'

const updateMany = () => prisma.aiConversation.updateMany as jest.Mock
const userUpdateMany = () => prisma.user.updateMany as jest.Mock
const lastCall = () => updateMany().mock.calls[0][0]

beforeEach(() => {
  jest.clearAllMocks()
  updateMany().mockResolvedValue({ count: 1 })
  userUpdateMany().mockResolvedValue({ count: 1 })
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

  it('revokes the user step-up window', async () => {
    await suspendConversations('user-1', undefined)
    expect(userUpdateMany()).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { stepUpVerifiedAt: null },
    })
  })

  it('still succeeds if clearing the step-up window fails', async () => {
    userUpdateMany().mockRejectedValue(new Error('db down'))
    await expect(suspendConversations('user-1', undefined)).resolves.toBe(1)
  })

  // The order is the safety property, and on this path it matters more than on
  // the lock path. A SUSPENDED_BY_USER thread is reopened by the chat page,
  // which reactivates every suspended thread whenever the stamp is live and
  // never spends the stamp. So if the suspension were written first and the
  // clear then failed, the stamp would stay live as a reusable key for the rest
  // of its window and one tap on the chat link would reopen what she fled.
  // Cleared first, a failed suspension leaves her unsuspended and unstamped:
  // nothing to reopen, no window to ride.
  it('clears the step-up window BEFORE it writes the suspension', async () => {
    await suspendConversations('user-1', undefined)
    const cleared = userUpdateMany().mock.invocationCallOrder[0]
    const suspended = updateMany().mock.invocationCallOrder[0]
    expect(cleared).toBeDefined()
    expect(suspended).toBeDefined()
    expect(cleared).toBeLessThan(suspended)
  })

  it('still suspends the threads when the clear fails', async () => {
    userUpdateMany().mockRejectedValue(new Error('db down'))
    await suspendConversations('user-1', undefined)
    expect(lastCall().data.status).toBe('SUSPENDED_BY_USER')
  })

  it('has already cleared the step-up window when the suspension write fails', async () => {
    updateMany().mockRejectedValue(new Error('db down'))
    await suspendConversations('user-1', undefined)
    expect(userUpdateMany()).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { stepUpVerifiedAt: null },
    })
  })

  // POST /api/chatrestore/panic documents that it always answers { ok: true }.
  it('never throws when the suspension write fails, and reports zero', async () => {
    updateMany().mockRejectedValue(new Error('db down'))
    await expect(suspendConversations('user-1', undefined)).resolves.toBe(0)
  })
})

describe('lockConversationForSafety', () => {
  beforeEach(() => {
    ;(prisma.aiConversation.updateMany as jest.Mock).mockResolvedValue({ count: 1 })
  })

  it('locks the thread that tripped the pipeline', async () => {
    await lockConversationForSafety('user-1', 'conv-1')
    const arg = (prisma.aiConversation.updateMany as jest.Mock).mock.calls[0][0]
    expect(arg.data.status).toBe('LOCKED_BY_SAFETY')
    expect(arg.where).toMatchObject({ userId: 'user-1', id: 'conv-1' })
  })

  it('does nothing when there is no thread to lock', async () => {
    await lockConversationForSafety('user-1', undefined)
    expect(prisma.aiConversation.updateMany).not.toHaveBeenCalled()
  })

  // The crisis response must reach the user even if this write fails.
  it('never throws', async () => {
    ;(prisma.aiConversation.updateMany as jest.Mock).mockRejectedValue(new Error('db down'))
    await expect(lockConversationForSafety('user-1', 'conv-1')).resolves.toBeUndefined()
  })

  // A lock must ask for a code of its own, not inherit one entered just before.
  it('clears the step-up window, and only that', async () => {
    await lockConversationForSafety('user-1', 'conv-1')
    expect(userUpdateMany()).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { stepUpVerifiedAt: null },
    })
  })

  it('never throws when clearing the step-up window fails', async () => {
    userUpdateMany().mockRejectedValue(new Error('db down'))
    await expect(lockConversationForSafety('user-1', 'conv-1')).resolves.toBeUndefined()
  })

  // The order is the safety property. Each write is fail-soft, so either can
  // fail alone. If the lock were written first, a failed clear would leave the
  // member locked AND still stamped: the unsafe direction, and one the
  // one-shot consumption in reopenAfterStepUp does not cover, since she may
  // never have asked to resume. Cleared first, a failed lock leaves her
  // unlocked with no stamp, which is safe by construction.
  it('clears the step-up window BEFORE it writes the lock', async () => {
    await lockConversationForSafety('user-1', 'conv-1')
    const cleared = userUpdateMany().mock.invocationCallOrder[0]
    const locked = updateMany().mock.invocationCallOrder[0]
    expect(cleared).toBeDefined()
    expect(locked).toBeDefined()
    expect(cleared).toBeLessThan(locked)
  })

  it('still locks the thread when the clear fails', async () => {
    userUpdateMany().mockRejectedValue(new Error('db down'))
    await lockConversationForSafety('user-1', 'conv-1')
    expect(updateMany().mock.calls[0][0].data.status).toBe('LOCKED_BY_SAFETY')
  })

  it('has already cleared the step-up window when the lock write fails', async () => {
    updateMany().mockRejectedValue(new Error('db down'))
    await expect(lockConversationForSafety('user-1', 'conv-1')).resolves.toBeUndefined()
    expect(userUpdateMany()).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { stepUpVerifiedAt: null },
    })
  })
})

describe('unlockConversations', () => {
  beforeEach(() => {
    ;(prisma.aiConversation.updateMany as jest.Mock).mockResolvedValue({ count: 2 })
  })

  it('reopens both closed states', async () => {
    await unlockConversations('user-1')
    const arg = (prisma.aiConversation.updateMany as jest.Mock).mock.calls[0][0]
    expect(arg.where.status.in).toEqual(['SUSPENDED_BY_USER', 'LOCKED_BY_SAFETY'])
    expect(arg.data.status).toBe('ACTIVE')
    expect(arg.data.suspendedAt).toBeNull()
  })

  it('is always scoped to the calling user', async () => {
    await unlockConversations('user-1')
    expect((prisma.aiConversation.updateMany as jest.Mock).mock.calls[0][0].where.userId).toBe(
      'user-1'
    )
  })
})

// Only a redeemed STEP_UP code may set the stamp. Handing a claimed stamp back
// after a failed unlock would be a second writer of a non-null value, and a
// safety lock that fired in between would have its clear undone by it.
describe('reopenAfterStepUp when the reopening fails', () => {
  it('does not write the stamp back', async () => {
    const stamped = new Date()
    ;(prisma.user.findUnique as jest.Mock).mockResolvedValue({ stepUpVerifiedAt: stamped })
    updateMany().mockRejectedValue(new Error('db down'))

    await expect(reopenAfterStepUp('user-1')).rejects.toThrow('db down')

    // The claim is the only user write, and it writes null.
    expect(userUpdateMany()).toHaveBeenCalledTimes(1)
    for (const [arg] of userUpdateMany().mock.calls) {
      expect(arg.data.stepUpVerifiedAt).toBeNull()
    }
  })
})
