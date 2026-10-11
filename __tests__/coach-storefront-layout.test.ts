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
    expect(result.map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'ABOUT'])
  })

  it('drops a hidden section', () => {
    const result = resolveLayout([
      { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
      { kind: 'FAQ', isVisible: false, sortOrder: 2, settings: {} },
    ])
    expect(result.map((s) => s.kind)).not.toContain('FAQ')
  })

  it('REGRESSION: keeps BANNER and IDENTITY even when stored hidden', () => {
    // The API forbids hiding them, but a row written before that guard -- or
    // by hand -- must not produce a nameless, pictureless page.
    const result = resolveLayout([
      { kind: 'BANNER', isVisible: false, sortOrder: 0, settings: {} },
      { kind: 'IDENTITY', isVisible: false, sortOrder: 1, settings: {} },
      { kind: 'ABOUT', isVisible: true, sortOrder: 2, settings: {} },
    ])
    expect(result.map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'ABOUT'])
  })

  it('parses settings through parseSettings', () => {
    const result = resolveLayout([
      { kind: 'ABOUT', isVisible: true, sortOrder: 0, settings: { heading: 'My story', junk: 1 } },
    ])
    expect(result[0].settings).toEqual({ heading: 'My story', body: null })
  })

  it('REGRESSION: ties on sortOrder resolve by canonical order, deterministically', () => {
    // Two rows sharing a sortOrder must not reorder between requests.
    const rows = [
      { kind: 'ABOUT' as const, isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'BANNER' as const, isVisible: true, sortOrder: 0, settings: {} },
    ]
    expect(resolveLayout(rows).map((s) => s.kind)).toEqual(['BANNER', 'ABOUT'])
    expect(resolveLayout([...rows].reverse()).map((s) => s.kind)).toEqual(['BANNER', 'ABOUT'])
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
    expect(resolveLayout(rows).map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY'])
  })
})
