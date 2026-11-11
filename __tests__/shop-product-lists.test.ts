/**
 * @jest-environment node
 */

/**
 * Decoding `Product.images` and `Product.tags`.
 *
 * Both are `String` columns holding JSON arrays, and nothing decoded them on
 * the way out of the database. Meanwhile hooks/use-products.ts declares them
 * as `string[]`, so TypeScript raised no objection while every consumer -- the
 * four dashboard shop surfaces via components/shop/ProductDetail.tsx, the
 * ShopBrowser, the public /shop grid, the cart -- indexed and mapped over a
 * string. `images[0]` was the character `[`, and `tags.map` threw.
 *
 * These tests pin both halves of the fix: the parser's behaviour, and the fact
 * that both /api/products routes actually apply it. The second half is the one
 * that matters -- the parser existing while a route forgets to call it is
 * exactly the state this bug was already in.
 */
import {
  parseProductList,
  withParsedLists,
  withParsedListsAll,
} from '@/lib/shop/serialize'

describe('parseProductList', () => {
  it('decodes a JSON array, which is what the column normally holds', () => {
    expect(parseProductList('["a.png","b.png"]')).toEqual(['a.png', 'b.png'])
  })

  /** The specific old failure: indexing the raw string gave '['. */
  it('never yields a bare bracket as the first entry', () => {
    expect(parseProductList('["a.png"]')[0]).toBe('a.png')
    expect(parseProductList('["a.png"]')[0]).not.toBe('[')
  })

  it('returns an empty array for an empty or whitespace column', () => {
    expect(parseProductList('')).toEqual([])
    expect(parseProductList('   ')).toEqual([])
  })

  it('returns an empty array for null and undefined', () => {
    expect(parseProductList(null)).toEqual([])
    expect(parseProductList(undefined)).toEqual([])
  })

  it('is idempotent, so applying it twice is harmless', () => {
    const once = parseProductList('["a.png"]')
    expect(parseProductList(once)).toEqual(['a.png'])
  })

  /**
   * Not a legacy case. `columns()` and both update paths in
   * lib/shop/products.ts write `tags: input.tags.join(',')` while writing
   * `images: JSON.stringify(...)` -- so the two columns are encoded
   * differently and this is the CURRENT format of the tags column.
   */
  it('decodes a comma-separated list, which is how tags are written today', () => {
    expect(parseProductList('marriage, devotional')).toEqual(['marriage', 'devotional'])
    expect(parseProductList('marriage')).toEqual(['marriage'])
  })

  it('handles both encodings on the same row, since the columns differ', () => {
    const parsed = withParsedLists({
      images: '["a.png","b.png"]', // JSON, as products.ts writes images
      tags: 'marriage,devotional', // comma-joined, as products.ts writes tags
    })
    expect(parsed.images).toEqual(['a.png', 'b.png'])
    expect(parsed.tags).toEqual(['marriage', 'devotional'])
  })

  it('treats a lone JSON string as a single entry', () => {
    expect(parseProductList('"only.png"')).toEqual(['only.png'])
  })

  it('ignores JSON that is not a list', () => {
    expect(parseProductList('{"a":1}')).toEqual([])
    expect(parseProductList('42')).toEqual([])
    expect(parseProductList('true')).toEqual([])
  })

  it('drops non-string entries rather than passing them to an <img> tag', () => {
    expect(parseProductList('["a.png",null,7,"b.png"]')).toEqual(['a.png', 'b.png'])
  })

  it('never throws on malformed JSON -- a bad column must not take the page down', () => {
    expect(() => parseProductList('[not json')).not.toThrow()
    expect(parseProductList('[not json')).toEqual(['[not json'])
  })
})

describe('withParsedLists', () => {
  it('decodes both columns and leaves the rest of the row alone', () => {
    const row = {
      id: 'p1',
      name: 'A Book',
      price: 10,
      images: '["a.png"]',
      tags: '["marriage"]',
    }
    expect(withParsedLists(row)).toEqual({
      id: 'p1',
      name: 'A Book',
      price: 10,
      images: ['a.png'],
      tags: ['marriage'],
    })
  })

  it('supplies empty arrays when a row carries neither column', () => {
    const parsed = withParsedLists({ id: 'p1' })
    expect(parsed.images).toEqual([])
    expect(parsed.tags).toEqual([])
  })

  it('decodes every row in a list', () => {
    const parsed = withParsedListsAll([
      { id: 'a', images: '["a.png"]', tags: '' },
      { id: 'b', images: '', tags: '["x"]' },
    ])
    expect(parsed.map((p) => p.images)).toEqual([['a.png'], []])
    expect(parsed.map((p) => p.tags)).toEqual([[], ['x']])
  })

  /** What the consumers' own `Product` type has always promised. */
  it('produces arrays that can be indexed and mapped without throwing', () => {
    const parsed = withParsedLists({ id: 'p1', images: '["a.png"]', tags: '["x","y"]' })
    expect(parsed.images[0]).toBe('a.png')
    expect(() => parsed.tags.map((t) => t.toUpperCase())).not.toThrow()
    expect(parsed.tags.length).toBe(2)
  })
})

/**
 * The routes the dashboards actually call. ProductDetail (client, client/
 * staff/ambassador/coach dashboards) reads /api/products/[slug]; ShopBrowser
 * and the public grid read /api/products.
 */
describe('the /api/products routes decode the list columns', () => {
  const findMany = jest.fn()
  const count = jest.fn()
  const readShopProduct = jest.fn()

  beforeAll(() => {
    jest.resetModules()

    jest.doMock('@/lib/prisma', () => ({
      prisma: {
        product: {
          findMany: (...a: unknown[]) => findMany(...a),
          count: (...a: unknown[]) => count(...a),
        },
      },
    }))
    jest.doMock('@/lib/shop/products', () => ({
      readShopProduct: (...a: unknown[]) => readShopProduct(...a),
      updateShopProduct: jest.fn(),
      archiveShopProduct: jest.fn(),
      createShopProduct: jest.fn(),
    }))
    jest.doMock('@/lib/shop/display', () => ({
      withDisplayPrices: async (rows: Record<string, unknown>[]) =>
        rows.map((r) => ({ ...r, displayPrice: 11.5, basePrice: 10, shippingPerUnit: null })),
    }))
    jest.doMock('@/lib/course-builder/access', () => ({
      currentCourseActor: jest.fn().mockResolvedValue(null),
    }))
    jest.doMock('@/lib/rate-limit', () => ({ rateLimit: () => ({ success: true }) }))
    jest.doMock('@/lib/security/client-ip', () => ({ rateLimitIp: () => '127.0.0.1' }))
  })

  afterAll(() => jest.dontMock('@/lib/prisma'))

  it('returns images and tags as arrays from the detail route', async () => {
    readShopProduct.mockResolvedValue({
      id: 'p1',
      name: 'A Book',
      slug: 'a-book',
      status: 'PUBLISHED',
      // The real encodings: images as JSON, tags comma-joined.
      images: '["https://cdn.example.test/a.png"]',
      tags: 'marriage,devotional',
    })

    const { GET } = await import('@/app/api/products/[slug]/route')
    const res = await GET({} as never, { params: Promise.resolve({ slug: 'a-book' }) } as never)
    const body = await res.json()

    expect(body.product.images).toEqual(['https://cdn.example.test/a.png'])
    expect(body.product.tags).toEqual(['marriage', 'devotional'])
    // The price decoration still happens; parsing must not have replaced it.
    expect(body.product.displayPrice).toBe(11.5)
  })

  it('returns images and tags as arrays from the list route', async () => {
    findMany.mockResolvedValue([
      { id: 'p1', name: 'A Book', slug: 'a-book', images: '["a.png"]', tags: 'marriage' },
      { id: 'p2', name: 'B Book', slug: 'b-book', images: '', tags: '' },
    ])
    count.mockResolvedValue(2)

    const { GET } = await import('@/app/api/products/route')
    const res = await GET({
      headers: new Headers(),
      url: 'https://myvow.online/api/products',
    } as never)
    const body = await res.json()

    expect(body.products[0].images).toEqual(['a.png'])
    expect(body.products[0].tags).toEqual(['marriage'])
    expect(body.products[1].images).toEqual([])
    expect(body.products[1].tags).toEqual([])
    expect(body.products[0].displayPrice).toBe(11.5)
  })
})
