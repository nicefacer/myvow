import { sanitizeCommunityText } from '@/lib/community/sanitize'

describe('sanitizeCommunityText', () => {
  it('drops an anchor href but keeps its visible text', () => {
    expect(sanitizeCommunityText('See <a href="http://evil.com">this guide</a> now'))
      .toBe('See this guide now')
  })
  it('removes script/style and other tags entirely', () => {
    expect(sanitizeCommunityText('hi<script>steal()</script><b>there</b>')).toBe('hithere')
  })
  it('leaves a bare url as plain text (renderer never linkifies)', () => {
    expect(sanitizeCommunityText('read https://myvow.test/x please'))
      .toBe('read https://myvow.test/x please')
  })
  it('collapses 3+ blank lines to a single blank line and trims', () => {
    expect(sanitizeCommunityText('a\n\n\n\nb   ')).toBe('a\n\nb')
  })
  it('caps length', () => {
    expect(sanitizeCommunityText('x'.repeat(20), 10)).toHaveLength(10)
  })
})
