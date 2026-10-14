import { resolveLayout } from '@/lib/coach-storefront/layout'
import { SECTION_KINDS } from '@/lib/coach-storefront/sections'

describe('resolveLayout', () => {
  it('REGRESSION: no rows falls back to the canonical order, not a blank page', () => {
    // Every existing published profile and every backfilled one has no rows.
    const result = resolveLayout([])
    expect(result.map((s) => s.kind)).toEqual([...SECTION_KINDS])
  })

  it('orders by sortOrder, not by insertion', () => {
    const result = resolveLayout([
      { kind: 'ABOUT', isVisible: true, sortOrder: 20, settings: {} },
      { kind: 'BANNER', isVisible: true, sortOrder: 5, settings: {} },
      { kind: 'IDENTITY', isVisible: true, sortOrder: 10, settings: {} },
    ])
    // CONTACT_CTA is always-visible, so it is re-added (canonically last).
    expect(result.map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'ABOUT', 'CONTACT_CTA'])
  })

  it('drops a hidden section', () => {
    const result = resolveLayout([
      { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
      { kind: 'FAQ', isVisible: false, sortOrder: 2, settings: {} },
    ])
    expect(result.map((s) => s.kind)).not.toContain('FAQ')
  })

  it('REGRESSION: keeps BANNER, IDENTITY and CONTACT_CTA even when stored hidden', () => {
    // The API forbids hiding them, but a row written before that guard -- or
    // by hand -- must not produce a nameless, pictureless page.
    const result = resolveLayout([
      { kind: 'BANNER', isVisible: false, sortOrder: 0, settings: {} },
      { kind: 'IDENTITY', isVisible: false, sortOrder: 1, settings: {} },
      { kind: 'ABOUT', isVisible: true, sortOrder: 2, settings: {} },
      { kind: 'CONTACT_CTA', isVisible: false, sortOrder: 3, settings: {} },
    ])
    expect(result.map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'ABOUT', 'CONTACT_CTA'])
  })

  it('REGRESSION: a CONTACT_CTA hidden back when it was an inert text block renders again', () => {
    // Hideable until the section became the enquiry chatbox. Rows stored hidden
    // then must not leave a storefront with no way to contact the coach.
    const result = resolveLayout([
      { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
      { kind: 'CONTACT_CTA', isVisible: false, sortOrder: 2, settings: {} },
      { kind: 'ABOUT', isVisible: true, sortOrder: 3, settings: {} },
    ])
    expect(result.map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'CONTACT_CTA', 'ABOUT'])
  })

  it('parses settings through parseSettings', () => {
    const result = resolveLayout([
      { kind: 'ABOUT', isVisible: true, sortOrder: 0, settings: { heading: 'My story', junk: 1 } },
    ])
    expect(result.find((s) => s.kind === 'ABOUT')?.settings).toEqual({ heading: 'My story', body: null })
  })

  it('REGRESSION: ties on sortOrder resolve by canonical order, deterministically', () => {
    // Two rows sharing a sortOrder must not reorder between requests.
    const rows = [
      { kind: 'ABOUT' as const, isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'BANNER' as const, isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'IDENTITY' as const, isVisible: true, sortOrder: 5, settings: {} },
    ]
    const expected = ['BANNER', 'ABOUT', 'IDENTITY', 'CONTACT_CTA']
    expect(resolveLayout(rows).map((s) => s.kind)).toEqual(expected)
    expect(resolveLayout([...rows].reverse()).map((s) => s.kind)).toEqual(expected)
  })

  it('falls back when every stored kind is unrecognized, rather than rendering nothing', () => {
    const rows = [{ kind: 'LEGACY_BLOCK' as never, isVisible: true, sortOrder: 0, settings: {} }]
    expect(resolveLayout(rows).map((s) => s.kind)).toEqual([...SECTION_KINDS])
  })

  it('drops one unrecognized kind but keeps the recognized rows, without falling back', () => {
    // A stale enum row sitting beside valid ones is what a removed kind produces.
    const rows = [
      { kind: 'BANNER' as const, isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'LEGACY_BLOCK' as never, isVisible: true, sortOrder: 1, settings: {} },
      { kind: 'IDENTITY' as const, isVisible: true, sortOrder: 2, settings: {} },
    ]
    expect(resolveLayout(rows).map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'CONTACT_CTA'])
  })

  it('REGRESSION: re-adds an omitted BANNER, IDENTITY and CONTACT_CTA at their canonical position', () => {
    // ALWAYS_VISIBLE only rescues a row that exists but is hidden. A row set
    // that never contained them must still not produce a nameless page, or one
    // with no enquiry path.
    const result = resolveLayout([{ kind: 'ABOUT', isVisible: true, sortOrder: 0, settings: {} }])
    expect(result.map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'ABOUT', 'CONTACT_CTA'])
  })

  it('does not duplicate the always-visible kinds when they are already present', () => {
    const result = resolveLayout([
      { kind: 'IDENTITY', isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'ABOUT', isVisible: true, sortOrder: 1, settings: {} },
      { kind: 'BANNER', isVisible: true, sortOrder: 2, settings: {} },
      { kind: 'CONTACT_CTA', isVisible: true, sortOrder: 3, settings: {} },
    ])
    expect(result.map((s) => s.kind)).toEqual(['IDENTITY', 'ABOUT', 'BANNER', 'CONTACT_CTA'])
  })
})
