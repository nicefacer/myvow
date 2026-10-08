import { stripLinks } from '@/lib/text/strip-links'

describe('stripLinks', () => {
  it('removes a scheme URL and collapses whitespace', () => {
    expect(stripLinks('visit https://evil.test/x now')).toBe('visit now')
  })

  it.each([
    ['see http://a.com now', 'see now'],
    ['see https://a.com/b?c=1 now', 'see now'],
    ['see www.a.com now', 'see now'],
    ['see foo.com/bar now', 'see now'],
    ['see sub.foo.co.uk/x now', 'see now'],
    ['mail mailto:x@y.com now', 'mail now'],
    ['run javascript:alert(1) now', 'run now'],
    ['see data:text/html,x now', 'see now'],
    ['see HTTPS://A.COM now', 'see now'],
    ['see WWW.A.COM now', 'see now'],
  ])('removes link in %p', (input, expected) => {
    expect(stripLinks(input)).toBe(expected)
  })

  it('leaves ordinary prose untouched (decimals and e.g.)', () => {
    expect(stripLinks('I rate it 3.5 stars, e.g. great')).toBe(
      'I rate it 3.5 stars, e.g. great',
    )
  })

  it('keeps ordinary sentence punctuation', () => {
    expect(stripLinks('It was great. Truly, a blessing!')).toBe(
      'It was great. Truly, a blessing!',
    )
  })

  it('keeps punctuation adjacent to a removed link', () => {
    expect(stripLinks('see www.spam.io/deal!!')).toBe('see !!')
  })

  it('returns empty string for a link-only input', () => {
    expect(stripLinks('https://evil.test/x')).toBe('')
    expect(stripLinks('  www.a.com  ')).toBe('')
    expect(stripLinks('foo.com/bar')).toBe('')
  })

  it('removes multiple links', () => {
    expect(stripLinks('a http://x.com b www.y.org c z.io/p d')).toBe('a b c d')
  })
})

describe('stripLinks bare scheme words and pathological input', () => {
  it('keeps a bare "data:" word in prose', () => {
    expect(stripLinks('the data: it shows')).toBe('the data: it shows')
  })

  it('keeps a bare "http:" word in prose', () => {
    expect(stripLinks('Go to http: now')).toBe('Go to http: now')
  })

  it('still removes real scheme URLs whole', () => {
    expect(stripLinks('run javascript:alert(1) now')).toBe('run now')
    expect(stripLinks('see https://a.com/b?c=1 now')).toBe('see now')
  })

  it('handles pathological input without throwing', () => {
    expect(typeof stripLinks('a.'.repeat(5000))).toBe('string')
    expect(typeof stripLinks('www.' + '!'.repeat(5000) + 'a')).toBe('string')
    expect(typeof stripLinks('a-'.repeat(5000) + '.com')).toBe('string')
  })
})
