/**
 * The single-subject rule, as pure logic.
 *
 * assertSingleSubject mirrors the knowledge_owners_one_subject CHECK
 * constraint. The constraint is the one that cannot be bypassed; this is the
 * one that fails earlier and says why. Both are tested, in this file and in
 * knowledge-owner.integration.test.ts, because a guard that drifts from the
 * constraint it mirrors is worse than no guard: it reports success for a row
 * the database is about to reject.
 *
 * Pure by design -- no database, no clock -- so every branch is reachable
 * here, the same discipline src/lib/scripture/books.ts follows.
 */
import { assertSingleSubject, subjectFieldFor } from '@/lib/knowledge/owner'

describe('assertSingleSubject', () => {
  it('accepts each kind carrying its own subject', () => {
    expect(() => assertSingleSubject({ kind: 'CHURCH', churchId: 'c1' })).not.toThrow()
    expect(() => assertSingleSubject({ kind: 'INSTITUTION', institutionId: 'i1' })).not.toThrow()
    expect(() => assertSingleSubject({ kind: 'INDIVIDUAL', userId: 'u1' })).not.toThrow()
  })

  // A row with two subjects belongs to two tenants at once, so "whose library
  // is this" would have two right answers at the point it is a security
  // boundary.
  it('REGRESSION: refuses an owner carrying two subjects', () => {
    expect(() => assertSingleSubject({ kind: 'CHURCH', churchId: 'c1', userId: 'u1' })).toThrow(
      /one subject only/
    )
  })

  it('refuses a subject that disagrees with the kind', () => {
    expect(() => assertSingleSubject({ kind: 'INDIVIDUAL', churchId: 'c1' })).toThrow(
      /must carry userId/
    )
  })

  it('refuses an owner with no subject at all', () => {
    expect(() => assertSingleSubject({ kind: 'INSTITUTION' })).toThrow(/needs a institutionId/)
  })

  // Null and whitespace arrive from form input and from optional columns. An
  // owner created from them would pass a truthiness check and fail the
  // constraint.
  it('treats null, undefined and blank as absent', () => {
    expect(() => assertSingleSubject({ kind: 'CHURCH', churchId: null })).toThrow(/needs a churchId/)
    expect(() => assertSingleSubject({ kind: 'CHURCH', churchId: '   ' })).toThrow(
      /needs a churchId/
    )
    expect(() =>
      assertSingleSubject({ kind: 'CHURCH', churchId: 'c1', userId: '  ' })
    ).not.toThrow()
  })

  it('refuses a kind it has never heard of', () => {
    expect(() =>
      assertSingleSubject({ kind: 'DENOMINATION' as never, churchId: 'c1' })
    ).toThrow(/Unknown knowledge owner kind/)
  })
})

describe('subjectFieldFor', () => {
  it('names the one column each kind owns', () => {
    expect(subjectFieldFor('CHURCH')).toBe('churchId')
    expect(subjectFieldFor('INSTITUTION')).toBe('institutionId')
    expect(subjectFieldFor('INDIVIDUAL')).toBe('userId')
  })

  it('throws rather than returning undefined for an unknown kind', () => {
    expect(() => subjectFieldFor('PARISH' as never)).toThrow(/Unknown knowledge owner kind/)
  })
})
