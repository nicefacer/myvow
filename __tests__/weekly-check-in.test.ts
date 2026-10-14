/**
 * @jest-environment node
 */
jest.mock('@/lib/rls', () => ({ withRls: jest.fn() }))
jest.mock('@/lib/encryption', () => ({
  PHI_KEY_VERSION: 2,
  encryptToBytes: (s: string) => Buffer.from(`sealed:${s}`),
  decryptFromBytes: (b: Buffer) => b.toString().replace(/^sealed:/, ''),
}))

import { withRls } from '@/lib/rls'
import {
  averageScore,
  checkInInputSchema,
  checkInPromptContext,
  CheckInValidationError,
  formatCheckInContext,
  listWeeklyCheckIns,
  saveWeeklyCheckIn,
  trendBetween,
  weekStartFor,
  isoDate,
} from '@/lib/weekly-check-in'

const scores = { emotionalStability: 3, boundaryConsistency: 4, communication: 2, spiritualPractice: 5, hope: 4 }

function fakeTx(result: unknown) {
  const tx = {
    weeklyCheckIn: {
      upsert: jest.fn().mockResolvedValue(result),
      findMany: jest.fn().mockResolvedValue(result),
    },
  }
  ;(withRls as jest.Mock).mockImplementation((_u: string, _r: string, fn: (t: unknown) => unknown) => fn(tx))
  return tx
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    userId: 'u1',
    weekStart: new Date('2026-09-28T00:00:00Z'),
    ...scores,
    encryptedNote: null,
    keyVersion: 2,
    createdAt: new Date('2026-09-28T10:00:00Z'),
    updatedAt: new Date('2026-09-28T10:00:00Z'),
    ...overrides,
  }
}

beforeEach(() => jest.clearAllMocks())

describe('weekStartFor', () => {
  it.each([
    ['2026-09-28T12:00:00Z', '2026-09-28'], // Monday
    ['2026-10-04T23:59:59Z', '2026-09-28'], // Sunday belongs to the week before
    ['2026-10-01T00:00:00Z', '2026-09-28'], // Thursday
    ['2026-01-01T08:00:00Z', '2025-12-29'], // across a year boundary
  ])('%s -> %s', (at, monday) => {
    expect(isoDate(weekStartFor(new Date(at)))).toBe(monday)
  })
})

describe('checkInInputSchema', () => {
  it('accepts five 1-5 scores and an optional note', () => {
    expect(checkInInputSchema.safeParse(scores).success).toBe(true)
    expect(checkInInputSchema.safeParse({ ...scores, note: 'good week' }).success).toBe(true)
  })
  it.each([0, 6, 2.5, '3'])('rejects score %p', (bad) => {
    expect(checkInInputSchema.safeParse({ ...scores, hope: bad }).success).toBe(false)
  })
  it('rejects a missing score, unknown keys and an overlong note', () => {
    const { hope: _hope, ...missing } = scores
    expect(checkInInputSchema.safeParse(missing).success).toBe(false)
    expect(checkInInputSchema.safeParse({ ...scores, userId: 'someone-else' }).success).toBe(false)
    expect(checkInInputSchema.safeParse({ ...scores, note: 'x'.repeat(2001) }).success).toBe(false)
  })
})

describe('averageScore / trendBetween', () => {
  it('averages to one decimal', () => {
    expect(averageScore(scores)).toBe(3.6)
  })
  it('reports per-dimension change from the previous check-in, newest first', () => {
    expect(trendBetween([scores])).toBeNull()
    expect(trendBetween([scores, { ...scores, hope: 2, communication: 3 }])).toEqual({
      emotionalStability: 0,
      boundaryConsistency: 0,
      communication: -1,
      spiritualPractice: 0,
      hope: 2,
    })
  })
})

describe('saveWeeklyCheckIn', () => {
  it('upserts this week under withRls with the note sealed', async () => {
    const tx = fakeTx(row({ encryptedNote: Buffer.from('sealed:held my boundary') }))
    const view = await saveWeeklyCheckIn('u1', 'MEMBER', { ...scores, note: '  held my boundary ' }, new Date('2026-10-01T09:00:00Z'))
    expect(withRls).toHaveBeenCalledWith('u1', 'MEMBER', expect.any(Function))
    const arg = tx.weeklyCheckIn.upsert.mock.calls[0][0]
    expect(arg.where.userId_weekStart.userId).toBe('u1')
    expect(isoDate(arg.where.userId_weekStart.weekStart)).toBe('2026-09-28')
    expect(arg.create.encryptedNote.toString()).toBe('sealed:held my boundary')
    expect(arg.create).not.toHaveProperty('note')
    expect(view).toMatchObject({ weekStart: '2026-09-28', note: 'held my boundary', hope: 4 })
  })

  it('stores no note when it is blank', async () => {
    const tx = fakeTx(row())
    await saveWeeklyCheckIn('u1', 'MEMBER', { ...scores, note: '   ' })
    expect(tx.weeklyCheckIn.upsert.mock.calls[0][0].update.encryptedNote).toBeNull()
  })

  it('rejects invalid input before touching the database', async () => {
    fakeTx(row())
    await expect(saveWeeklyCheckIn('u1', 'MEMBER', { ...scores, hope: 9 })).rejects.toBeInstanceOf(CheckInValidationError)
    expect(withRls).not.toHaveBeenCalled()
  })
})

describe('listWeeklyCheckIns / prompt context', () => {
  it('reads newest first and bounds the page size', async () => {
    const tx = fakeTx([row()])
    const out = await listWeeklyCheckIns('u1', 'MEMBER', 1000)
    expect(tx.weeklyCheckIn.findMany.mock.calls[0][0]).toMatchObject({
      where: { userId: 'u1' },
      orderBy: { weekStart: 'desc' },
      take: 52,
    })
    expect(out[0].weekStart).toBe('2026-09-28')
  })

  it('summarises scores only -- never the private note', async () => {
    fakeTx([
      row({ encryptedNote: Buffer.from('sealed:SECRET NOTE') }),
      row({ id: 'r0', weekStart: new Date('2026-09-21T00:00:00Z'), hope: 2 }),
    ])
    const text = await checkInPromptContext('u1', 'MEMBER')
    expect(text).toContain('Week of 2026-09-28')
    expect(text).toContain('Hope 4/5')
    expect(text).toContain('Hope up 2')
    expect(text).not.toContain('SECRET')
  })

  it('is empty when there are no check-ins or the read fails', async () => {
    expect(formatCheckInContext([])).toBe('')
    ;(withRls as jest.Mock).mockRejectedValue(new Error('db down'))
    await expect(checkInPromptContext('u1', 'MEMBER')).resolves.toBe('')
  })
})
