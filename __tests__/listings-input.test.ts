import {
  ListingInputError,
  MAX_PRICE_CENTS,
  assertDateOrder,
  formatCents,
  listingSchema,
  normalisePrice,
  parsePriceToCents,
  statusAfterApproval,
} from '@/lib/listings/input'
import { featuredFirst } from '@/lib/listings/directory'
import { EMPTY_LISTING, buildListingPayload } from '@/components/listings/ListingForm'
import { formValuesFor } from '@/components/listings/ListingStudio'

jest.mock('@/lib/prisma', () => ({ prisma: {} }))

describe('parsePriceToCents', () => {
  it('reads what a person types, exactly, without float error', () => {
    expect(parsePriceToCents('49.99')).toBe(4999)
    expect(parsePriceToCents('0.1')).toBe(10)
    expect(parsePriceToCents('120')).toBe(12000)
    expect(parsePriceToCents('19.9')).toBe(1990)
    expect(parsePriceToCents(5)).toBe(500)
    expect(parsePriceToCents(' 7.05 ')).toBe(705)
  })

  it('refuses anything it cannot read exactly', () => {
    for (const bad of ['', 'abc', '-5', '1,000', '$5', '1.999', '1.', '.5', null, undefined]) {
      expect(parsePriceToCents(bad as string)).toBeNull()
    }
  })
})

describe('normalisePrice', () => {
  it('free is always zero, whatever price was typed', () => {
    expect(normalisePrice({ isFree: true, price: '99', currency: 'USD' })).toEqual({ isFree: true, priceCents: 0, currency: 'USD' })
  })

  it('paid needs a readable price within bounds', () => {
    expect(normalisePrice({ isFree: false, price: '49.99', currency: 'USD' }).priceCents).toBe(4999)
    expect(() => normalisePrice({ isFree: false, price: '', currency: 'USD' })).toThrow(ListingInputError)
    expect(() => normalisePrice({ isFree: false, price: '0.50', currency: 'USD' })).toThrow(/at least/)
    expect(() => normalisePrice({ isFree: false, price: String(MAX_PRICE_CENTS / 100 + 1), currency: 'USD' })).toThrow(/too high/)
  })
})

describe('listing schemas', () => {
  const event = {
    entityType: 'EVENT',
    title: 'Marriage retreat',
    description: 'A weekend away for couples.',
    startDate: '2026-11-01T10:00:00Z',
    endDate: '2026-11-01T12:00:00Z',
  }

  it('defaults to a free community event in UTC', () => {
    const parsed = listingSchema.parse(event)
    expect(parsed).toMatchObject({ isFree: true, currency: 'USD', eventType: 'COMMUNITY_EVENT', timezone: 'UTC' })
  })

  it('requires dates for an event but not for a program', () => {
    expect(listingSchema.safeParse({ ...event, startDate: undefined }).success).toBe(false)
    expect(
      listingSchema.safeParse({ entityType: 'PROGRAM', title: 'Healing group', description: 'Eight weeks together.' }).success
    ).toBe(true)
  })

  it('accepts only https images and websites', () => {
    expect(listingSchema.safeParse({ ...event, imageUrl: 'http://x.example/a.png' }).success).toBe(false)
    expect(listingSchema.safeParse({ ...event, imageUrl: 'https://x.example/a.png' }).success).toBe(true)
    expect(listingSchema.safeParse({ ...event, imageUrl: '' }).success).toBe(true)
    expect(
      listingSchema.safeParse({ entityType: 'PROGRAM', title: 'Group', description: 'Eight weeks.', website: 'javascript:alert(1)' }).success
    ).toBe(false)
  })

  it('rejects an unknown type, delivery mode or currency', () => {
    expect(listingSchema.safeParse({ ...event, entityType: 'GROUP' }).success).toBe(false)
    expect(listingSchema.safeParse({ entityType: 'PROGRAM', title: 'G', description: 'x'.repeat(20) }).success).toBe(false)
    expect(
      listingSchema.safeParse({ entityType: 'PROGRAM', title: 'Group', description: 'Eight weeks.', deliveryMode: 'TELEPATHY' }).success
    ).toBe(false)
    expect(listingSchema.safeParse({ ...event, currency: 'DOLLARS' }).success).toBe(false)
  })
})

describe('assertDateOrder', () => {
  it('refuses an end before the start, and allows missing dates', () => {
    expect(() => assertDateOrder('2026-11-02T00:00:00Z', '2026-11-01T00:00:00Z')).toThrow(/after the start/)
    expect(() => assertDateOrder('2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')).not.toThrow()
    expect(() => assertDateOrder(undefined, '2026-11-01T00:00:00Z')).not.toThrow()
  })
})

describe('statusAfterApproval (owner rule 2026-10-12)', () => {
  it('a free listing goes live on approval; a paid one waits for its fee', () => {
    expect(statusAfterApproval(false)).toBe('LIVE')
    expect(statusAfterApproval(true)).toBe('APPROVED')
  })
})

describe('formatCents', () => {
  it('formats minor units as money', () => {
    expect(formatCents(4999)).toBe('$49.99')
    expect(formatCents(0)).toBe('$0.00')
  })
})

describe('featuredFirst', () => {
  it('puts live boosts first and otherwise keeps query order', () => {
    const rows = [
      { id: 'a', featured: false },
      { id: 'b', featured: true },
      { id: 'c', featured: false },
      { id: 'd', featured: true },
    ]
    expect(featuredFirst(rows).map((r) => r.id)).toEqual(['b', 'd', 'a', 'c'])
  })
})

describe('the listing form payload', () => {
  it('sends no price for a free listing and the typed price for a paid one', () => {
    const free = buildListingPayload('PROGRAM', { ...EMPTY_LISTING, title: 'T', description: 'D', isFree: true, price: '30' })
    expect(free).toMatchObject({ entityType: 'PROGRAM', isFree: true, price: undefined })
    const paid = buildListingPayload('PROGRAM', { ...EMPTY_LISTING, title: 'T', description: 'D', isFree: false, price: '30' })
    expect(paid).toMatchObject({ isFree: false, price: '30' })
  })

  it('round-trips a paid event back into the edit form', () => {
    const values = formValuesFor({
      id: 'p',
      entityType: 'EVENT',
      status: 'CHANGES_REQUESTED',
      adminNote: null,
      moderationFlag: null,
      createdAt: '',
      listingFeeCents: null,
      listingFeeCurrency: null,
      entity: {
        title: 'Retreat',
        description: 'A weekend',
        isFree: false,
        ticketTiers: JSON.stringify([{ name: 'General admission', price: 120 }]),
        eventType: 'RETREAT',
        capacity: 20,
        startDate: '2026-11-01T10:00:00.000Z',
      },
    })
    expect(values).toMatchObject({ title: 'Retreat', isFree: false, price: '120.00', eventType: 'RETREAT', capacity: '20' })
    expect(values.startDate).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  })
})
