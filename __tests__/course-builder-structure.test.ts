/**
 * @jest-environment node
 */
import { assertPermutation, planMove, positionsFor, nextPosition, courseSlug, totalMinutes, formatMinutes, CourseStructureError } from '@/lib/course-builder/structure'
import { itemId, hexSuffix } from '@/lib/course-builder/ids'

describe('assertPermutation', () => {
  it('accepts a reordering of exactly the existing ids', () => {
    expect(() => assertPermutation(['a', 'b', 'c'], ['c', 'a', 'b'])).not.toThrow()
  })
  it.each([
    [['a', 'b'], ['a']],
    [['a', 'b'], ['a', 'b', 'c']],
    [['a', 'b'], ['a', 'a']],
    [['a', 'b'], ['a', 'x']],
  ])('rejects %j -> %j', (existing, ordered) => {
    expect(() => assertPermutation(existing, ordered)).toThrow(CourseStructureError)
  })
})

describe('planMove', () => {
  it('moves within one parent', () => {
    expect(planMove({ itemId: 'a', sourceIds: ['a', 'b', 'c'], targetIds: ['a', 'b', 'c'], sameParent: true, toIndex: 2 })).toEqual({
      source: ['b', 'c', 'a'],
      target: ['b', 'c', 'a'],
    })
  })
  it('moves between parents', () => {
    expect(planMove({ itemId: 'b', sourceIds: ['a', 'b'], targetIds: ['x', 'y'], sameParent: false, toIndex: 1 })).toEqual({
      source: ['a'],
      target: ['x', 'b', 'y'],
    })
  })
  it('clamps an out-of-range index', () => {
    expect(planMove({ itemId: 'a', sourceIds: ['a'], targetIds: ['x'], sameParent: false, toIndex: 99 }).target).toEqual(['x', 'a'])
    expect(planMove({ itemId: 'a', sourceIds: ['a', 'b'], targetIds: ['a', 'b'], sameParent: true, toIndex: -5 }).target).toEqual(['a', 'b'])
  })
  it('refuses to move an item that is not in the source', () => {
    expect(() => planMove({ itemId: 'z', sourceIds: ['a'], targetIds: [], sameParent: false, toIndex: 0 })).toThrow(CourseStructureError)
  })
})

describe('positions', () => {
  it('writes dense positions', () => {
    expect(positionsFor(['x', 'y'])).toEqual([{ id: 'x', position: 0 }, { id: 'y', position: 1 }])
  })
  it('appends after the highest position', () => {
    expect(nextPosition([])).toBe(0)
    expect(nextPosition([0, 4, 2])).toBe(5)
  })
})

describe('courseSlug', () => {
  it('is url-safe with a suffix', () => {
    expect(courseSlug('Healing After Betrayal!', 'abcd1234')).toBe('healing-after-betrayal-abcd1234')
    expect(courseSlug('Cafe  Creme -- 2', 'ff')).toBe('cafe-creme-2-ff')
    expect(courseSlug('!!!', '00')).toBe('course-00')
  })
  it('stays within the column length', () => {
    expect(courseSlug('x'.repeat(300)).length).toBeLessThanOrEqual(100)
  })
  it('differs between calls by default', () => {
    expect(courseSlug('Same')).not.toBe(courseSlug('Same'))
  })
})

describe('durations', () => {
  it('sums lesson estimates and formats them', () => {
    expect(totalMinutes([{ lessons: [{ estimatedMinutes: 30 }, { estimatedMinutes: 45 }] }, { lessons: [{ estimatedMinutes: -5 }] }])).toBe(75)
    expect(formatMinutes(0)).toBe('Not estimated')
    expect(formatMinutes(45)).toBe('45 min')
    expect(formatMinutes(60)).toBe('1 hr')
    expect(formatMinutes(75)).toBe('1 hr 15 min')
  })
})

describe('ids', () => {
  it('mints ids matching the content schema pattern', () => {
    for (let i = 0; i < 50; i++) expect(itemId()).toMatch(/^[A-Za-z0-9_-]{10}$/)
    expect(hexSuffix()).toMatch(/^[0-9a-f]{8}$/)
  })
})
