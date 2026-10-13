/**
 * The coach's side of MyVow Shopping.
 *
 * `/shop` is a community digital marketplace: approved members sell their own
 * digital products there, and the shop aggregates them alongside the NGO's own
 * stock. `Product.sellerUserId` is what makes a product somebody's; it is null
 * for NGO stock, which is every row that existed before Slice 23.
 *
 * DIGITAL ONLY, and enforced in three places on purpose. The form defaults it,
 * this module sets it, and a CHECK constraint in the migration refuses the row
 * -- because `isPhysical` DEFAULTS to true, so any future caller that forgets
 * produces exactly the row the rule forbids. A route is one caller; the
 * constraint is the rule.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export class ShopError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'ShopError'
  }
}

export const NAME_MAX = 160
export const DESCRIPTION_MAX = 5000

export interface SellerProductRow {
  id: string
  name: string
  slug: string
  description: string
  category: string
  price: string
  currency: string
  status: string
  rejectionReason: string | null
  sellerApprovedAt: string | null
  boostedUntil: string | null
  /** Units sold, from order items. */
  unitsSold: number
  /** Gross taken, as a decimal string. */
  grossRevenue: string
  createdAt: string
  publicHref: string | null
}

export interface ProductInput {
  name: string
  description: string
  longDescription?: string | null
  category: string
  /** Major units as a decimal string. Never a float. */
  price: string
  /** Where the buyer downloads it. Required: a digital product with no asset is not one. */
  digitalAsset: string
  images?: string | null
  tags?: string | null
}

/** Categories a member may sell into. Digital goods only. */
export const SELLER_CATEGORIES = [
  'Books',
  'Devotionals',
  'Music',
  'Art',
  'Courses',
  'Worksheets',
  'Templates',
] as const

export function isSellerCategory(value: unknown): value is (typeof SELLER_CATEGORIES)[number] {
  return typeof value === 'string' && (SELLER_CATEGORIES as readonly string[]).includes(value)
}

function slugFor(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  // `slug` is @unique across every product, NGO stock included, so two
  // sellers naming a product the same thing is the expected case.
  return `${base || 'product'}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * One seller's products, with what each has sold.
 *
 * Revenue is summed from OrderItem rather than held on the product, so it
 * cannot drift from the orders it describes.
 */
export async function listSellerProducts(sellerUserId: string): Promise<SellerProductRow[]> {
  const products = await prisma.product.findMany({
    where: { sellerUserId },
    orderBy: { createdAt: 'desc' },
    include: {
      orderItems: {
        // Only orders that were actually paid for. Counting a PENDING order
        // as revenue is how a seller's earnings page overstates what they
        // have made and then appears to lose money when it is cancelled.
        where: { order: { paymentStatus: 'PAID' } },
        select: { quantity: true, totalPrice: true },
      },
    },
  })

  return products.map((product) => {
    const unitsSold = product.orderItems.reduce((sum, item) => sum + item.quantity, 0)
    const gross = product.orderItems.reduce((sum, item) => sum + Number(item.totalPrice), 0)
    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      category: product.category,
      price: product.price.toString(),
      currency: product.currency,
      status: product.status,
      rejectionReason: product.rejectionReason,
      sellerApprovedAt: product.sellerApprovedAt?.toISOString() ?? null,
      boostedUntil: product.boostedUntil?.toISOString() ?? null,
      unitsSold,
      grossRevenue: gross.toFixed(2),
      createdAt: product.createdAt.toISOString(),
      publicHref: product.status === 'PUBLISHED' ? `/shop/${product.slug}` : null,
    }
  })
}

/**
 * Submits a product for approval.
 *
 * Always PENDING_APPROVAL -- a seller cannot publish straight to the shop, and
 * the status is not taken from the request body. The previous shape of this
 * kind of route accepted a status and trusted it unless the caller was an
 * admin, which puts the gate one forgotten check away from being open.
 */
export async function createSellerProduct(sellerUserId: string, input: ProductInput) {
  const name = input.name?.trim()
  if (!name) throw new ShopError(400, 'A name is required.')
  if (name.length > NAME_MAX) throw new ShopError(400, 'That name is too long.')

  const description = input.description?.trim()
  if (!description) throw new ShopError(400, 'A description is required.')
  if (description.length > DESCRIPTION_MAX) throw new ShopError(400, 'That description is too long.')

  if (!isSellerCategory(input.category)) {
    throw new ShopError(400, 'Choose one of the listed categories.')
  }

  // A decimal string straight into the Decimal column: parsing to a float and
  // back is where cents go missing.
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(input.price?.trim() ?? '')) {
    throw new ShopError(400, 'A price like 9 or 9.99, and no more than two decimals.')
  }
  if (Number(input.price) <= 0) {
    throw new ShopError(400, 'A price above zero is required.')
  }

  const digitalAsset = input.digitalAsset?.trim()
  if (!digitalAsset) {
    throw new ShopError(400, 'A download link or file is required for a digital product.')
  }

  return prisma.product.create({
    data: {
      sellerUserId,
      name,
      slug: slugFor(name),
      description,
      longDescription: input.longDescription?.trim() || null,
      category: input.category,
      tags: input.tags?.trim() || '',
      price: input.price.trim(),
      currency: 'USD',
      images: input.images?.trim() || '',
      digitalAsset,
      // The whole rule, stated here as well as in the CHECK constraint:
      // members sell digital goods only, so there is nothing to ship and no
      // inventory to run out of.
      isPhysical: false,
      inventory: 0,
      status: 'PENDING_APPROVAL',
    },
  })
}

/** Headline numbers for the coach's shop page. */
export async function sellerTotals(sellerUserId: string): Promise<{
  listed: number
  awaitingReview: number
  unitsSold: number
  grossRevenue: string
}> {
  const products = await listSellerProducts(sellerUserId)
  return {
    listed: products.filter((p) => p.status === 'PUBLISHED').length,
    awaitingReview: products.filter((p) => p.status === 'PENDING_APPROVAL').length,
    unitsSold: products.reduce((sum, p) => sum + p.unitsSold, 0),
    grossRevenue: products.reduce((sum, p) => sum + Number(p.grossRevenue), 0).toFixed(2),
  }
}
