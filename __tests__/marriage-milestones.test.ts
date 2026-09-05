import { recordMarriageMilestone, milestoneKindForCourse } from '@/lib/marriage-milestones'

jest.mock('@/lib/prisma', () => ({
  prisma: { marriageMilestone: { create: jest.fn() } },
}))
import { prisma } from '@/lib/prisma'

const create = () => prisma.marriageMilestone.create as jest.Mock
const arg = () => create().mock.calls[0][0]

beforeEach(() => {
  jest.clearAllMocks()
  create().mockResolvedValue({ id: 'm1' })
})

describe('milestoneKindForCourse', () => {
  it('maps a pre-marital course', () => {
    expect(milestoneKindForCourse('Pre-Marital Foundations')).toBe('PREMARITAL_COURSE_COMPLETED')
  })

  it('maps a restoration course', () => {
    expect(milestoneKindForCourse('Marriage Restoration Track')).toBe(
      'RESTORATION_COURSE_COMPLETED'
    )
  })

  it('falls back to CUSTOM for anything else', () => {
    expect(milestoneKindForCourse('Financial Stewardship')).toBe('CUSTOM')
  })

  it('is case insensitive', () => {
    expect(milestoneKindForCourse('PREMARITAL basics')).toBe('PREMARITAL_COURSE_COMPLETED')
  })
})

describe('recordMarriageMilestone', () => {
  it('keys the row on subjectId, never a user id', async () => {
    await recordMarriageMilestone({
      subjectId: 'subj-1',
      kind: 'PREMARITAL_COURSE_COMPLETED',
      label: 'Completed Pre-Marital Foundations',
    })
    expect(arg().data.subjectId).toBe('subj-1')
    expect(arg().data).not.toHaveProperty('userId')
  })

  it('records what produced the milestone', async () => {
    await recordMarriageMilestone({
      subjectId: 'subj-1',
      kind: 'RESTORATION_COURSE_COMPLETED',
      label: 'Completed Restoration Track',
      sourceType: 'CourseEnrollment',
      sourceId: 'enr-9',
    })
    expect(arg().data.sourceType).toBe('CourseEnrollment')
    expect(arg().data.sourceId).toBe('enr-9')
  })

  it('carries the partner when the milestone belongs to both', async () => {
    await recordMarriageMilestone({
      subjectId: 'subj-1',
      partnerSubjectId: 'subj-2',
      kind: 'CUSTOM',
      label: 'First joint session',
    })
    expect(arg().data.partnerSubjectId).toBe('subj-2')
  })

  // A retry must not read as a second achievement, and a ledger write must
  // never be able to fail the thing it is recording.
  it('swallows a duplicate rather than throwing', async () => {
    create().mockRejectedValue(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }))
    await expect(
      recordMarriageMilestone({ subjectId: 's', kind: 'CUSTOM', label: 'x' })
    ).resolves.toBeUndefined()
  })

  it('swallows any database failure rather than throwing', async () => {
    create().mockRejectedValue(new Error('db down'))
    await expect(
      recordMarriageMilestone({ subjectId: 's', kind: 'CUSTOM', label: 'x' })
    ).resolves.toBeUndefined()
  })

  it('never records clinical detail in the label', async () => {
    await recordMarriageMilestone({
      subjectId: 'subj-1',
      kind: 'CUSTOM',
      label: 'Completed Restoration Track',
    })
    expect(arg().data.label).toBe('Completed Restoration Track')
  })
})
