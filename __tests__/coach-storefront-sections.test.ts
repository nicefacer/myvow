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
  it('is banner and identity -- a storefront with no name or picture cannot convert', () => {
    expect([...ALWAYS_VISIBLE].sort()).toEqual(['BANNER', 'IDENTITY'])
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

describe('the WORK section (Slice 23)', () => {
  it('is in the canonical order, after credentials', () => {
    expect(SECTION_KINDS).toContain('WORK')
    expect(SECTION_KINDS.indexOf('WORK')).toBeGreaterThan(SECTION_KINDS.indexOf('CREDENTIALS'))
  })

  it('is hideable -- a coach with no work yet must be able to turn it off', () => {
    expect(ALWAYS_VISIBLE).not.toContain('WORK')
  })

  it('takes a coach-authored heading and body like the other text sections', () => {
    expect(parseSettings('WORK', { heading: 'What I am working on', body: 'Six live engagements.' })).toEqual({
      heading: 'What I am working on',
      body: 'Six live engagements.',
    })
  })
})
