import { slugify, uniqueSlug } from '@/lib/coach-products/slug'

describe('slugify', () => {
  it('lowercases and dashes spaces', () => {
    expect(slugify('Marriage Restoration Coaching')).toBe('marriage-restoration-coaching')
  })

  it('strips punctuation and collapses separators', () => {
    expect(slugify('Grief & Loss: A 6-Week Journey!!')).toBe('grief-loss-a-6-week-journey')
  })

  it('trims leading and trailing dashes', () => {
    expect(slugify('  --Hello--  ')).toBe('hello')
  })

  it('falls back to "product" when nothing survives', () => {
    expect(slugify('!!!')).toBe('product')
    expect(slugify('')).toBe('product')
  })
})

describe('uniqueSlug', () => {
  it('returns the base when free', () => {
    expect(uniqueSlug('grief-therapy', ['marriage-coaching'])).toBe('grief-therapy')
  })

  it('suffixes -2 on first collision', () => {
    expect(uniqueSlug('grief-therapy', ['grief-therapy'])).toBe('grief-therapy-2')
  })

  it('keeps counting past taken suffixes', () => {
    expect(uniqueSlug('grief-therapy', ['grief-therapy', 'grief-therapy-2', 'grief-therapy-3'])).toBe(
      'grief-therapy-4'
    )
  })

  it('compares case-insensitively', () => {
    expect(uniqueSlug('grief-therapy', ['GRIEF-THERAPY'])).toBe('grief-therapy-2')
  })
})
