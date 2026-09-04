import { recordPanicEvent } from '@/lib/panic'

jest.mock('@/lib/prisma', () => ({
  prisma: { crisisEvent: { create: jest.fn() } },
}))
import { prisma } from '@/lib/prisma'

const create = () => prisma.crisisEvent.create as jest.Mock
const arg = () => create().mock.calls[0][0]

beforeEach(() => {
  jest.clearAllMocks()
  create().mockResolvedValue({ id: 'ce1' })
})

describe('recordPanicEvent', () => {
  it('attributes the event to the real user', async () => {
    await recordPanicEvent('user-1', 2)
    expect(arg().data.userId).toBe('user-1')
  })

  // The route this replaces hardcoded userId = 'dummy-user-id', so every row
  // it ever wrote pointed at a user that does not exist.
  it('never writes a placeholder user id', async () => {
    await recordPanicEvent('user-1', 1)
    expect(arg().data.userId).not.toMatch(/dummy|guest|test/i)
  })

  it('names the trigger so panics are distinguishable from other events', async () => {
    await recordPanicEvent('user-1', 1)
    expect(arg().data.trigger).toBe('PANIC_ANCHOR')
  })

  it('records how many threads were suspended', async () => {
    await recordPanicEvent('user-1', 3)
    expect(arg().data.interventions).toContain('3')
  })

  // Telemetry must never be able to break the safety action it is measuring.
  it('swallows a database failure rather than throwing', async () => {
    create().mockRejectedValue(new Error('db down'))
    await expect(recordPanicEvent('user-1', 1)).resolves.toBeUndefined()
  })

  it('records nothing about what the conversation contained', async () => {
    await recordPanicEvent('user-1', 1)
    const written = JSON.stringify(arg().data)
    expect(written).not.toMatch(/content|message|transcript/i)
  })
})
