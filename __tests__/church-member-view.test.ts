import { churchMemberView, CHURCH_MEMBER_VIEW_FIELDS } from '@/lib/church/member-view'

const base = {
  memberName: 'David Adeyemi',
  role: 'MEMBER' as const,
  status: 'ACTIVE' as const,
  joinedAt: new Date('2026-09-01T00:00:00Z'),
}

describe('churchMemberView', () => {
  it('returns the four roster fields', () => {
    const view = churchMemberView(base)
    expect(Object.keys(view).sort()).toEqual([...CHURCH_MEMBER_VIEW_FIELDS].sort())
    expect(view.memberName).toBe('David Adeyemi')
    expect(view.role).toBe('MEMBER')
    expect(view.status).toBe('ACTIVE')
  })

  it('renders joinedAt as a date string, and null while invited', () => {
    expect(churchMemberView(base).joinedAt).toBe('2026-09-01')
    expect(churchMemberView({ ...base, status: 'INVITED', joinedAt: null }).joinedAt).toBeNull()
  })

  // THE test for this subsystem. "Can we see which of our couples are
  // struggling" is a reasonable-sounding request from a pastor who wants to
  // help, and the answer has to be structurally no. If someone widens the
  // roster query later, this fails.
  it('REGRESSION: strips every field that is not on the roster', () => {
    const contaminated = {
      ...base,
      // Things that must never reach a church, drawn from the real models:
      subjectId: 'subject-token',
      userId: 'user-id',
      email: 'david@example.invalid',
      caseProfileId: 'case-1',
      riskLevel: 'URGENT',
      lastCrisisEventAt: new Date(),
      aiConversationCount: 12,
      journalEntryCount: 40,
      counselingSessionId: 'session-1',
      courseProgress: 0.5,
    }
    const view = churchMemberView(contaminated)
    expect(Object.keys(view).sort()).toEqual([...CHURCH_MEMBER_VIEW_FIELDS].sort())

    const serialised = JSON.stringify(view)
    for (const leak of [
      'subject-token',
      'user-id',
      'david@example.invalid',
      'case-1',
      'URGENT',
      'session-1',
    ]) {
      expect(serialised).not.toContain(leak)
    }
  })

  it('REGRESSION: the field list itself is exactly four entries', () => {
    // Guards against someone quietly appending to the constant.
    expect(CHURCH_MEMBER_VIEW_FIELDS).toHaveLength(4)
  })
})
