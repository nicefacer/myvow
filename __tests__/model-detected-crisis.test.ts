/**
 * Danger the model saw after the pre-flight passed a message is the case a
 * human most needs to see. It must land in the same sealed, PENDING queue,
 * and a failed write must never take the member's crisis screen with it.
 */
jest.mock('@/lib/prisma', () => ({
  prisma: { safetyEvent: { create: jest.fn() } },
}))

import { prisma } from '@/lib/prisma'
import { recordModelDetectedCrisis, openTriggerMessage } from '@/lib/safety'

const create = prisma.safetyEvent.create as jest.Mock

beforeEach(() => jest.clearAllMocks())

describe('recordModelDetectedCrisis', () => {
  it('files an URGENT, PENDING event with the trigger sealed, never in plaintext', async () => {
    create.mockResolvedValue({})
    await recordModelDetectedCrisis({
      userId: 'u1',
      subjectId: '00000000-0000-4000-8000-000000000001',
      caseId: 'case-1',
      messageContent: 'he said he would hurt me if I left',
    })

    expect(create).toHaveBeenCalledTimes(1)
    const data = create.mock.calls[0][0].data
    expect(data).toMatchObject({
      userId: 'u1',
      subjectId: '00000000-0000-4000-8000-000000000001',
      caseId: 'case-1',
      riskLevel: 'URGENT',
      status: 'PENDING',
    })
    expect(data.triggerMessage).toBeUndefined()
    expect(
      openTriggerMessage({ triggerMessage: null, encryptedTriggerMessage: data.encryptedTriggerMessage })
    ).toBe('he said he would hurt me if I left')
  })

  it('does not throw when the write fails', async () => {
    create.mockRejectedValue(new Error('db down'))
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    await expect(
      recordModelDetectedCrisis({ userId: 'u1', messageContent: 'x' })
    ).resolves.toBeUndefined()
    spy.mockRestore()
  })
})
