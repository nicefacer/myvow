/**
 * The seller path's own rules.
 *
 * Pinned review item: a seller marking a product physical must be refused
 * server-side. `/shop` takes digital goods from members only, and a defaulted
 * form checkbox is not a guard. Three layers enforce it -- the form, this
 * module, and a CHECK constraint in the migration -- because `isPhysical`
 * DEFAULTS to true, so any caller that simply forgets produces exactly the row
 * the rule forbids.
 *
 * These tests cover the validation and the module's own write shape; the
 * constraint itself needs Postgres and is exercised by the integration suite.
 */
import { SELLER_CATEGORIES, ShopError, createSellerProduct, isSellerCategory } from '@/lib/coach/shop'

const create = jest.fn()

jest.mock('@/lib/prisma', () => ({
  prisma: {
    product: {
      create: (...args: unknown[]) => create(...args),
      findMany: jest.fn().mockResolvedValue([]),
    },
  },
}))

const VALID = {
  name: 'Restoration Workbook',
  description: 'Twelve weeks of guided exercises.',
  category: 'Workbook-not-a-category',
  price: '19.99',
  digitalAsset: 'https://example.com/workbook.pdf',
}

beforeEach(() => {
  create.mockReset()
  create.mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
    id: 'p1',
    slug: data.slug,
    name: data.name,
    ...data,
  }))
})

describe('the digital-only rule (review focus 4)', () => {
  it('writes isPhysical false, so the row can never be a shippable good', async () => {
    await createSellerProduct('u1', { ...VALID, category: 'Books' })
    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0].data.isPhysical).toBe(false)
  })

  it('writes zero inventory -- a download cannot run out', async () => {
    await createSellerProduct('u1', { ...VALID, category: 'Books' })
    expect(create.mock.calls[0][0].data.inventory).toBe(0)
  })

  it('refuses a product with no download address', async () => {
    await expect(
      createSellerProduct('u1', { ...VALID, category: 'Books', digitalAsset: '  ' })
    ).rejects.toThrow(/download/i)
    expect(create).not.toHaveBeenCalled()
  })
})

describe('the status is never the caller’s to choose', () => {
  it('always submits for review, never straight to the shop', async () => {
    await createSellerProduct('u1', { ...VALID, category: 'Books' })
    expect(create.mock.calls[0][0].data.status).toBe('PENDING_APPROVAL')
  })

  it('attributes the product to the seller', async () => {
    await createSellerProduct('u7', { ...VALID, category: 'Books' })
    expect(create.mock.calls[0][0].data.sellerUserId).toBe('u7')
  })
})

describe('price validation', () => {
  it('takes a decimal string straight through, with no float round trip', async () => {
    await createSellerProduct('u1', { ...VALID, category: 'Books', price: '19.99' })
    // A string, not a number: parsing to a float and back is where cents go.
    expect(create.mock.calls[0][0].data.price).toBe('19.99')
  })

  it('refuses more than two decimal places', async () => {
    await expect(
      createSellerProduct('u1', { ...VALID, category: 'Books', price: '19.999' })
    ).rejects.toThrow(/two decimals/i)
  })

  it('refuses a free or negative price', async () => {
    await expect(
      createSellerProduct('u1', { ...VALID, category: 'Books', price: '0' })
    ).rejects.toThrow(/above zero/i)
    await expect(
      createSellerProduct('u1', { ...VALID, category: 'Books', price: '-5' })
    ).rejects.toThrow()
  })

  it('refuses a price that is not a number at all', async () => {
    await expect(
      createSellerProduct('u1', { ...VALID, category: 'Books', price: 'free' })
    ).rejects.toThrow()
  })
})

describe('category validation', () => {
  it('accepts a listed category', () => {
    for (const category of SELLER_CATEGORIES) {
      expect(isSellerCategory(category)).toBe(true)
    }
  })

  it('refuses anything else', async () => {
    expect(isSellerCategory('Apparel')).toBe(false)
    expect(isSellerCategory(null)).toBe(false)
    await expect(createSellerProduct('u1', VALID)).rejects.toThrow(/listed categories/i)
  })

  it('excludes physical-only categories from what a member may sell', () => {
    // Apparel and Accessories are on the public /shop filter because the NGO
    // ships them. A member cannot sell into them, which is the same rule as
    // isPhysical false stated at the category level.
    expect(isSellerCategory('Apparel')).toBe(false)
    expect(isSellerCategory('Accessories')).toBe(false)
  })
})

describe('text validation', () => {
  it('requires a name and a description', async () => {
    await expect(
      createSellerProduct('u1', { ...VALID, category: 'Books', name: '   ' })
    ).rejects.toThrow(/name is required/i)
    await expect(
      createSellerProduct('u1', { ...VALID, category: 'Books', description: '' })
    ).rejects.toThrow(/description is required/i)
  })

  it('raises a ShopError with a status, so the route maps it rather than 500ing', async () => {
    await expect(
      createSellerProduct('u1', { ...VALID, category: 'Books', name: '' })
    ).rejects.toBeInstanceOf(ShopError)
  })
})
