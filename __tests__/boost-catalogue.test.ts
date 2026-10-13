/**
 * The catalogue's internal consistency.
 *
 * The rule being tested is that a boost type cannot exist without the code to
 * apply it: every type names a real model and a title column, so a price an
 * admin sets always has something behind it.
 */
import {
  BOOST_ENTITY_TYPES,
  BOOST_TYPES,
  BOOST_TYPES_DEFERRED,
  boostEndsAt,
  boostTypesInOrder,
  isBoostEntityType,
} from '@/lib/boost/catalogue'

describe('BOOST_ENTITY_TYPES', () => {
  it('has no duplicates', () => {
    expect(new Set(BOOST_ENTITY_TYPES).size).toBe(BOOST_ENTITY_TYPES.length)
  })

  it('has metadata for every type, and no metadata for a type that is gone', () => {
    expect(Object.keys(BOOST_TYPES).sort()).toEqual([...BOOST_ENTITY_TYPES].sort())
  })

  it('covers the entity kinds the owner named that the schema can serve', () => {
    for (const type of ['BLOG_POST', 'EVENT', 'PROGRAM', 'PRODUCT', 'GROUP', 'COACH_PROFILE'] as const) {
      expect(BOOST_ENTITY_TYPES).toContain(type)
    }
  })

  it('defers newsletters explicitly rather than silently', () => {
    expect(BOOST_ENTITY_TYPES as readonly string[]).not.toContain('NEWSLETTER')
    const deferred = BOOST_TYPES_DEFERRED.find((d) => d.key === 'NEWSLETTER')
    expect(deferred).toBeDefined()
    expect(deferred!.why.length).toBeGreaterThan(20)
  })
})

describe('BOOST_TYPES metadata', () => {
  it.each([...BOOST_ENTITY_TYPES])('%s names a label, placement, model and title column', (type) => {
    const meta = BOOST_TYPES[type]
    expect(meta.label.trim()).not.toBe('')
    expect(meta.placement.trim()).not.toBe('')
    expect(meta.model.trim()).not.toBe('')
    expect(['displayName', 'title', 'name']).toContain(meta.titleField)
  })

  it.each([...BOOST_ENTITY_TYPES])('%s suggests a positive price and duration', (type) => {
    const meta = BOOST_TYPES[type]
    expect(meta.suggestedPrice).toBeGreaterThan(0)
    expect(meta.suggestedDurationDays).toBeGreaterThan(0)
  })

  it('maps each type to a distinct model -- two types on one table would collide', () => {
    const models = BOOST_ENTITY_TYPES.map((t) => BOOST_TYPES[t].model)
    expect(new Set(models).size).toBe(models.length)
  })
})

describe('isBoostEntityType', () => {
  it('accepts a real type', () => {
    expect(isBoostEntityType('EVENT')).toBe(true)
  })

  it('rejects anything else, including the deferred one', () => {
    expect(isBoostEntityType('NEWSLETTER')).toBe(false)
    expect(isBoostEntityType('event')).toBe(false)
    expect(isBoostEntityType('')).toBe(false)
    expect(isBoostEntityType(null)).toBe(false)
    expect(isBoostEntityType(7)).toBe(false)
    expect(isBoostEntityType(undefined)).toBe(false)
  })
})

describe('boostTypesInOrder', () => {
  it('returns every type, paired with its metadata', () => {
    const rows = boostTypesInOrder()
    expect(rows).toHaveLength(BOOST_ENTITY_TYPES.length)
    expect(rows[0].meta).toBe(BOOST_TYPES[rows[0].type])
  })
})

describe('boostEndsAt', () => {
  it('adds the duration to the given start', () => {
    const from = new Date('2026-10-13T12:00:00.000Z')
    expect(boostEndsAt(7, from).toISOString()).toBe('2026-10-20T12:00:00.000Z')
  })

  it('does not mutate the date it was given', () => {
    const from = new Date('2026-10-13T12:00:00.000Z')
    boostEndsAt(30, from)
    expect(from.toISOString()).toBe('2026-10-13T12:00:00.000Z')
  })

  it('crosses a month boundary', () => {
    expect(boostEndsAt(30, new Date('2026-10-13T00:00:00.000Z')).toISOString()).toBe(
      '2026-11-12T00:00:00.000Z'
    )
  })

  it('treats a zero duration as ending immediately rather than throwing', () => {
    const from = new Date('2026-10-13T00:00:00.000Z')
    expect(boostEndsAt(0, from).getTime()).toBe(from.getTime())
  })
})
