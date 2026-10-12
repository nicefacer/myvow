import { formatTypicalReply, usualReplyLine } from '@/lib/presence/format'

describe('formatTypicalReply', () => {
  it.each([
    [0, 'within a minute'],
    [1, 'about 1 minute'],
    [2, 'about 2 minutes'],
    [59, 'about 59 minutes'],
    [60, 'about 1 hour'],
    [90, 'about 2 hours'],
    [120, 'about 2 hours'],
    [1439, 'about 1 day'],
    [1440, 'about 1 day'],
    [2160, 'about 2 days'],
    [2880, 'about 2 days'],
  ])('%i minutes reads "%s"', (minutes, expected) => {
    expect(formatTypicalReply(minutes)).toBe(expected)
  })

  it('REGRESSION: never renders a day as raw minutes', () => {
    expect(formatTypicalReply(1440)).not.toMatch(/1440|minutes/)
  })

  it('REGRESSION: never reports zero of a unit', () => {
    expect(formatTypicalReply(0)).not.toMatch(/\b0\b/)
    expect(formatTypicalReply(0.4)).toBe('within a minute')
  })

  it('degrades to the fastest wording for a nonsense input rather than throwing', () => {
    expect(formatTypicalReply(Number.NaN)).toBe('within a minute')
    expect(formatTypicalReply(-5)).toBe('within a minute')
  })
})

describe('usualReplyLine', () => {
  it('reads as a sentence in both forms', () => {
    expect(usualReplyLine(0)).toBe('Usually replies within a minute')
    expect(usualReplyLine(45)).toBe('Usually replies in about 45 minutes')
    expect(usualReplyLine(1440)).toBe('Usually replies in about 1 day')
  })
})
