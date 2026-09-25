import { buildAllowlist } from '@/lib/scripture/allowlist'

describe('buildAllowlist', () => {
  it('takes the explicit reference of a source', () => {
    expect(buildAllowlist([{ reference: 'Ephesians 5:25' }])).toEqual(['Ephesians 5:25'])
  })

  it('takes citations found in a source body', () => {
    expect(
      buildAllowlist([{ body: 'As Colossians 3:13 says, bear with one another.' }])
    ).toEqual(['Colossians 3:13'])
  })

  it('normalises every spelling to one entry', () => {
    expect(
      buildAllowlist([{ reference: '1Co 13:4' }, { body: 'see First Corinthians 13:4' }])
    ).toEqual(['1 Corinthians 13:4'])
  })

  it('merges several sources, sorted and deduplicated', () => {
    expect(
      buildAllowlist([
        { reference: 'Ephesians 5:25' },
        { reference: 'Colossians 3:13', body: 'and Ephesians 5:25 again' },
      ])
    ).toEqual(['Colossians 3:13', 'Ephesians 5:25'])
  })

  it('drops an unresolvable reference rather than trusting it', () => {
    expect(buildAllowlist([{ reference: 'Hezekiah 3:1' }])).toEqual([])
  })

  // An empty allowlist is a normal turn, not an error. Retrieval legitimately
  // returns nothing much of the time.
  it('returns empty for no sources', () => {
    expect(buildAllowlist([])).toEqual([])
  })

  it('tolerates null and undefined fields', () => {
    expect(buildAllowlist([{ reference: null, body: null }, {}])).toEqual([])
  })

  it('recovers a lowercase, prose-wrapped reference', () => {
    expect(buildAllowlist([{ reference: "psalm 46:10 - 'be still, and know'" }])).toEqual([
      'Psalms 46:10',
    ])
  })

  it('still drops prose that names no real book', () => {
    expect(buildAllowlist([{ body: 'The ratio is 3:5 and it ran for 5:25 minutes.' }])).toEqual([])
  })
})
