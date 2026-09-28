import { canPost, canModerate, canView, type ForumRole } from '@/lib/coach-forum/access'
import { scoreFor } from '@/lib/coach-forum/posts'
import { normalizeQuery } from '@/lib/coach-forum/search'

describe('forum role predicates', () => {
  const roles: ForumRole[] = ['OWNER', 'MEMBER', 'BANNED', 'NONE']

  it('owner and member can post; banned and none cannot', () => {
    expect(roles.filter(canPost)).toEqual(['OWNER', 'MEMBER'])
  })

  it('only the owner moderates', () => {
    expect(roles.filter(canModerate)).toEqual(['OWNER'])
  })

  it('owner and member can view', () => {
    expect(roles.filter(canView)).toEqual(['OWNER', 'MEMBER'])
  })
})

describe('scoreFor', () => {
  it('weights likes*3 + reposts*5 + comments', () => {
    expect(scoreFor(0, 0, 0)).toBe(0)
    expect(scoreFor(2, 1, 3)).toBe(2 * 3 + 1 * 5 + 3)
  })
})

describe('normalizeQuery', () => {
  it('trims and caps length', () => {
    expect(normalizeQuery('  hello  ')).toBe('hello')
    expect(normalizeQuery('a'.repeat(200)).length).toBe(100)
  })
})
