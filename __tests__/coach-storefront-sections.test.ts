import {
  SECTION_KINDS,
  ALWAYS_VISIBLE,
  parseSettings,
} from '@/lib/coach-storefront/sections'

describe('SECTION_KINDS', () => {
  it('is the storefront order, banner and identity first', () => {
    expect(SECTION_KINDS.slice(0, 2)).toEqual(['BANNER', 'IDENTITY'])
  })

  it('contains every kind exactly once', () => {
    expect(new Set(SECTION_KINDS).size).toBe(SECTION_KINDS.length)
  })

  it('includes SESSIONS and CONTACT_CTA', () => {
    expect(SECTION_KINDS).toContain('SESSIONS')
    expect(SECTION_KINDS).toContain('CONTACT_CTA')
  })
})

describe('ALWAYS_VISIBLE', () => {
  it('is banner, identity and contact -- a storefront with no name, picture or enquiry path cannot convert', () => {
    expect([...ALWAYS_VISIBLE].sort()).toEqual(['BANNER', 'CONTACT_CTA', 'IDENTITY'])
  })

  it('REGRESSION: CONTACT_CTA cannot be hidden, because it is the only enquiry path', () => {
    expect(ALWAYS_VISIBLE).toContain('CONTACT_CTA')
  })
})

describe('parseSettings', () => {
  it('reads a well-formed blob', () => {
    expect(parseSettings('ABOUT', { heading: 'My story', body: 'Fifteen years.' })).toEqual({
      heading: 'My story',
      body: 'Fifteen years.',
    })
  })

  it('REGRESSION: an unknown key is ignored rather than passed through', () => {
    // A blob left behind by an older section version must not reach the page.
    const result = parseSettings('ABOUT', { heading: 'Hi', nonsense: { deeply: ['nested'] } })
    expect(result).toEqual({ heading: 'Hi', body: null })
  })

  it('REGRESSION: a wrong type yields the default, not a crash', () => {
    expect(parseSettings('ABOUT', { heading: 42, body: ['a'] })).toEqual({ heading: null, body: null })
  })

  it('REGRESSION: null, undefined and a non-object never throw', () => {
    for (const raw of [null, undefined, 'a string', 7, []]) {
      expect(parseSettings('ABOUT', raw)).toEqual({ heading: null, body: null })
    }
  })

  it('trims and caps a long heading rather than rejecting it', () => {
    const long = 'x'.repeat(500)
    const result = parseSettings('ABOUT', { heading: `  ${long}  ` })
    expect(result.heading).toHaveLength(120)
  })
})
