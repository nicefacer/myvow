/**
 * The release state machine for between-sessions notes.
 *
 * Pure, so every edge -- including every illegal one -- is asserted directly
 * rather than inferred from a route's behaviour. The property that matters is
 * that the counselor's visibility is a function of status alone, so a withdrawal
 * cannot be outlived by a cached grant.
 */
import {
  MEMBER_ACTIONABLE,
  canTransition,
  isVisibleToCounselor,
  nextStatus,
  type SessionNoteAction,
  type SessionNoteStatusName,
} from '@/lib/counselor/session-note-state'

const ALL_STATUSES: SessionNoteStatusName[] = ['DRAFT', 'RELEASED', 'REVOKED']
const ALL_ACTIONS: SessionNoteAction[] = ['MEMBER_RELEASE', 'MEMBER_REVOKE']

describe('nextStatus', () => {
  it('releases a draft', () => {
    expect(nextStatus('DRAFT', 'MEMBER_RELEASE')).toBe('RELEASED')
  })

  it('revokes a released note', () => {
    expect(nextStatus('RELEASED', 'MEMBER_REVOKE')).toBe('REVOKED')
  })

  it('refuses to revoke a draft the counselor never saw', () => {
    expect(nextStatus('DRAFT', 'MEMBER_REVOKE')).toBeNull()
  })

  it('refuses to release a note twice', () => {
    expect(nextStatus('RELEASED', 'MEMBER_RELEASE')).toBeNull()
  })

  it('treats REVOKED as terminal', () => {
    // Re-releasing the same row would mean one note carrying two separate acts
    // of consent with only the latest recorded. Sharing again means a new note.
    for (const action of ALL_ACTIONS) {
      expect(nextStatus('REVOKED', action)).toBeNull()
    }
  })

  it('never returns a status outside the enum', () => {
    for (const from of ALL_STATUSES) {
      for (const action of ALL_ACTIONS) {
        const to = nextStatus(from, action)
        if (to !== null) expect(ALL_STATUSES).toContain(to)
      }
    }
  })

  it('has exactly two legal edges in the whole machine', () => {
    const legal = ALL_STATUSES.flatMap((from) =>
      ALL_ACTIONS.filter((action) => canTransition(from, action)).map((action) => `${from}:${action}`)
    )
    expect(legal.sort()).toEqual(['DRAFT:MEMBER_RELEASE', 'RELEASED:MEMBER_REVOKE'])
  })
})

describe('isVisibleToCounselor', () => {
  it('hides a draft', () => {
    expect(isVisibleToCounselor('DRAFT')).toBe(false)
  })

  it('shows a released note', () => {
    expect(isVisibleToCounselor('RELEASED')).toBe(true)
  })

  it('hides a withdrawn note', () => {
    expect(isVisibleToCounselor('REVOKED')).toBe(false)
  })

  it('is true for exactly one status', () => {
    expect(ALL_STATUSES.filter(isVisibleToCounselor)).toEqual(['RELEASED'])
  })
})

describe('MEMBER_ACTIONABLE', () => {
  it('lists every status the member still has a move from', () => {
    const withMoves = ALL_STATUSES.filter((s) => ALL_ACTIONS.some((a) => canTransition(s, a)))
    expect([...MEMBER_ACTIONABLE].sort()).toEqual(withMoves.sort())
  })
})
