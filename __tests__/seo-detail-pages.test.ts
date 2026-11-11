/**
 * @jest-environment node
 */

/**
 * The server-side reads behind /shop/[slug] and /events/[slug].
 *
 * Both pages used to fetch their content in the browser, and converting them
 * to server components surfaced two bugs that the client versions had been
 * hiding. These tests pin the fixes:
 *
 *   - An event is looked up BY SLUG. The old page called
 *     `/api/events?slug=<slug>`, an endpoint with no slug parameter, and took
 *     the first result -- so every event URL rendered whichever event starts
 *     next.
 *   - `images` and `tags` are JSON-encoded strings in the Product table and
 *     nothing decoded them, so `images[0]` returned the character `[` and
 *     `tags.map` threw on any product that had tags.
 */
import { publicProductView, INDEXABLE_PRODUCT_STATUSES } from '@/lib/shop/public-product'
import { publicEventBySlug, LIVE_EVENT_STATUSES } from '@/lib/events/public-event'

const findUnique = jest.fn()

jest.mock('@/lib/prisma', () => ({
  prisma: { event: { findUnique: (...args: unknown[]) => findUnique(...args) } },
}))

const readShopProduct = jest.fn()
jest.mock('@/lib/shop/products', () => ({
  readShopProduct: (...args: unknown[]) => readShopProduct(...args),
}))

jest.mock('@/lib/shop/display', () => ({
  // The real one reads the admin fee from the database. The fee calculation is
  // tested elsewhere; what matters here is that the view passes it through.
  withDisplayPrices: async (rows: Record<string, unknown>[]) =>
    rows.map((r) => ({ ...r, basePrice: 10, displayPrice: 11.5, transactionFees: 1.5, shippingPerUnit: null })),
}))

jest.mock('@/lib/course-builder/access', () => ({
  currentCourseActor: jest.fn().mockResolvedValue(null),
}))

function productRow(over: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    name: 'A Marriage Rebuilt',
    slug: 'a-marriage-rebuilt',
    description: 'A short book.',
    longDescription: null,
    category: 'Books',
    price: 10,
    salePrice: null,
    currency: 'USD',
    inventory: 4,
    isPhysical: true,
    sku: 'SKU-1',
    status: 'PUBLISHED',
    // The encodings lib/shop/products.ts actually writes: images as a JSON
    // array, tags comma-joined.
    images: JSON.stringify(['https://cdn.example.test/a.png', '/local/b.png']),
    tags: 'marriage,devotional',
    shippingCents: null,
    ...over,
  }
}

beforeEach(() => {
  findUnique.mockReset()
  readShopProduct.mockReset()
})

describe('publicProductView', () => {
  it('decodes the images JSON column into a real array', async () => {
    readShopProduct.mockResolvedValue(productRow())
    const product = await publicProductView('a-marriage-rebuilt')

    expect(product?.images).toEqual(['https://cdn.example.test/a.png', '/local/b.png'])
    // The specific old failure: indexing the raw JSON string gave '['.
    expect(product?.images[0]).not.toBe('[')
  })

  it('decodes the comma-joined tags column, so rendering them cannot throw', async () => {
    readShopProduct.mockResolvedValue(productRow())
    const product = await publicProductView('a-marriage-rebuilt')

    expect(product?.tags).toEqual(['marriage', 'devotional'])
    // tags.map on a string is a TypeError, which is what crashed the old page.
    expect(() => product!.tags.map((t) => t)).not.toThrow()
  })

  it.each([
    ['an empty string', '', []],
    ['a bare comma-separated list', 'marriage, devotional', ['marriage', 'devotional']],
    ['malformed JSON', '[not json', ['[not json']],
    ['a JSON object', '{"a":1}', []],
  ])('survives %s in a list column', async (_label, raw, expected) => {
    readShopProduct.mockResolvedValue(productRow({ tags: raw }))
    const product = await publicProductView('a-marriage-rebuilt')
    expect(product?.tags).toEqual(expected)
  })

  it('shows the fee-inclusive display price, not the raw column', async () => {
    readShopProduct.mockResolvedValue(productRow())
    const product = await publicProductView('a-marriage-rebuilt')
    expect(product?.displayPrice).toBe(11.5)
    expect(product?.basePrice).toBe(10)
  })

  it('strikes through the original price only when the product is on sale', async () => {
    readShopProduct.mockResolvedValue(productRow())
    expect((await publicProductView('a-marriage-rebuilt'))?.compareAtPrice).toBeNull()

    readShopProduct.mockResolvedValue(productRow({ price: 20, salePrice: 12 }))
    expect((await publicProductView('a-marriage-rebuilt'))?.compareAtPrice).toBe(20)
  })

  it('treats a digital product as always in stock and a sold-out physical one as not', async () => {
    readShopProduct.mockResolvedValue(productRow({ isPhysical: false, inventory: 0 }))
    expect((await publicProductView('x'))?.inStock).toBe(true)

    readShopProduct.mockResolvedValue(productRow({ isPhysical: true, inventory: 0 }))
    expect((await publicProductView('x'))?.inStock).toBe(false)
  })

  it('marks a draft product non-indexable while still returning it', async () => {
    readShopProduct.mockResolvedValue(productRow({ status: 'DRAFT' }))
    const product = await publicProductView('a-marriage-rebuilt')
    expect(product?.indexable).toBe(false)
  })

  it.each([...INDEXABLE_PRODUCT_STATUSES])('marks %s indexable', async (status) => {
    readShopProduct.mockResolvedValue(productRow({ status }))
    expect((await publicProductView('x'))?.indexable).toBe(true)
  })

  it('leaves visibility to readShopProduct rather than deciding it here', async () => {
    readShopProduct.mockResolvedValue(null)
    expect(await publicProductView('a-marriage-rebuilt')).toBeNull()
    expect(readShopProduct).toHaveBeenCalled()
  })

  it('rejects a slug that could not be one, without a query', async () => {
    expect(await publicProductView('../../etc/passwd')).toBeNull()
    expect(readShopProduct).not.toHaveBeenCalled()
  })
})

describe('publicEventBySlug', () => {
  const start = new Date('2030-06-01T15:00:00.000Z')

  function eventRow(over: Record<string, unknown> = {}) {
    return {
      id: 'e1',
      title: 'Rebuilding Trust',
      slug: 'rebuilding-trust-workshop',
      description: 'A workshop.',
      eventType: 'WORKSHOP',
      category: 'Marriage',
      startDate: start,
      endDate: new Date('2030-06-01T18:00:00.000Z'),
      location: 'Grace Hall, Atlanta, GA',
      capacity: 80,
      registeredCount: 10,
      isFree: true,
      featuredImage: null,
      status: 'PUBLISHED',
      registrationClose: null,
      _count: { registrations: 12 },
      ...over,
    }
  }

  /**
   * The headline fix. The old page asked an endpoint that ignores `slug`, so
   * it could only ever show the soonest event.
   */
  it('looks the event up by its slug', async () => {
    findUnique.mockResolvedValue(eventRow())
    const event = await publicEventBySlug('rebuilding-trust-workshop')

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { slug: 'rebuilding-trust-workshop' } }),
    )
    expect(event?.slug).toBe('rebuilding-trust-workshop')
  })

  it('reads eventType, the column that exists, not the absent `type`', async () => {
    findUnique.mockResolvedValue(eventRow())
    const event = await publicEventBySlug('rebuilding-trust-workshop')
    expect(event?.eventType).toBe('WORKSHOP')
  })

  it('prefers the live relation count over the counter column', async () => {
    findUnique.mockResolvedValue(eventRow({ registeredCount: 10, _count: { registrations: 12 } }))
    expect((await publicEventBySlug('rebuilding-trust-workshop'))?.registeredCount).toBe(12)
  })

  it.each([...LIVE_EVENT_STATUSES])('treats %s as indexable', async (status) => {
    findUnique.mockResolvedValue(eventRow({ status }))
    expect((await publicEventBySlug('rebuilding-trust-workshop'))?.indexable).toBe(true)
  })

  it('hides a draft or unapproved event entirely', async () => {
    findUnique.mockResolvedValue(eventRow({ status: 'DRAFT' }))
    expect(await publicEventBySlug('rebuilding-trust-workshop')).toBeNull()

    findUnique.mockResolvedValue(eventRow({ status: 'PENDING_APPROVAL' }))
    expect(await publicEventBySlug('rebuilding-trust-workshop')).toBeNull()
  })

  it('keeps a cancelled event reachable but out of the index', async () => {
    findUnique.mockResolvedValue(eventRow({ status: 'CANCELLED' }))
    const event = await publicEventBySlug('rebuilding-trust-workshop')
    expect(event).not.toBeNull()
    expect(event?.indexable).toBe(false)
    expect(event?.registrationClosed).toBe(true)
  })

  it('closes registration once the event has already finished', async () => {
    findUnique.mockResolvedValue(
      eventRow({
        startDate: new Date('2020-01-01T10:00:00.000Z'),
        endDate: new Date('2020-01-01T12:00:00.000Z'),
      }),
    )
    const event = await publicEventBySlug('rebuilding-trust-workshop')
    expect(event?.registrationClosed).toBe(true)
  })

  /**
   * The register endpoint accepts PUBLISHED and REGISTRATION_OPEN only and
   * answers 409 for anything else. An ONGOING event still has an indexable
   * page, so "indexable" and "registrable" are not the same question -- and if
   * they drift, the page offers a button that fails.
   */
  it.each([
    ['PUBLISHED', false],
    ['REGISTRATION_OPEN', false],
    ['REGISTRATION_CLOSED', true],
    ['ONGOING', true],
    ['COMPLETED', true],
    ['CANCELLED', true],
  ])('registration for %s is closed=%s, matching the register endpoint', async (status, expected) => {
    findUnique.mockResolvedValue(eventRow({ status }))
    expect((await publicEventBySlug('x'))?.registrationClosed).toBe(expected)
  })

  it('closes registration when the registration window has passed', async () => {
    findUnique.mockResolvedValue(eventRow({ registrationClose: new Date('2020-01-01T00:00:00.000Z') }))
    expect((await publicEventBySlug('x'))?.registrationClosed).toBe(true)
  })

  it('reports full only when capacity is reached, and never when uncapped', async () => {
    findUnique.mockResolvedValue(eventRow({ capacity: 12, _count: { registrations: 12 } }))
    expect((await publicEventBySlug('x'))?.full).toBe(true)

    findUnique.mockResolvedValue(eventRow({ capacity: null, _count: { registrations: 999 } }))
    expect((await publicEventBySlug('x'))?.full).toBe(false)
  })

  /**
   * The events roll falls back to SAMPLE_EVENTS when nothing is published, so
   * those links have to lead to a page rather than a 404.
   */
  it('falls back to the sample library for a sample slug', async () => {
    findUnique.mockResolvedValue(null)
    const event = await publicEventBySlug('rebuilding-trust-workshop')
    expect(event?.isSample).toBe(true)
    expect(event?.title).toBeTruthy()
  })

  it('falls back to samples when the database is unreachable', async () => {
    findUnique.mockRejectedValue(new Error('no database'))
    const event = await publicEventBySlug('communication-webinar')
    expect(event?.isSample).toBe(true)
  })

  it('returns null for a slug that is in neither the table nor the samples', async () => {
    findUnique.mockResolvedValue(null)
    expect(await publicEventBySlug('no-such-event-anywhere')).toBeNull()
  })

  it('rejects a slug that could not be one, without a query', async () => {
    expect(await publicEventBySlug('../../secret')).toBeNull()
    expect(findUnique).not.toHaveBeenCalled()
  })
})
