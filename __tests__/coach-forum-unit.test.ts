import { scoreFor } from '@/lib/coach-forum/posts'
import { normalizeQuery } from '@/lib/coach-forum/search'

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
