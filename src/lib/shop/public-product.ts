/**
 * One product, read on the server, with its list columns actually decoded.
 *
 * This exists so the public product page can be server-rendered. It used to
 * fetch /api/products/[slug] from the browser, so a crawler without JavaScript
 * read a loading skeleton: no name, no price, no description. Everything a
 * search engine or an answer engine needs was behind a fetch it does not make.
 *
 * `images` and `tags` are decoded through lib/shop/serialize.ts, which explains
 * what went wrong when nothing decoded them (and why the two columns are not
 * even encoded the same way). The API routes apply it too, so this page and
 * every other shop surface now receive the same shape.
 */
import { readShopProduct } from '@/lib/shop/products'
import { withDisplayPrices } from '@/lib/shop/display'
import { currentCourseActor } from '@/lib/course-builder/access'
import { parseProductList } from '@/lib/shop/serialize'

/** A product as a server-rendered page wants it: no JSON left to decode. */
export interface PublicProduct {
  id: string
  name: string
  slug: string
  description: string
  longDescription: string | null
  category: string
  /** Decoded from the `images` JSON column. Empty when absent or malformed. */
  images: string[]
  /** Decoded from the `tags` JSON column. Empty when absent or malformed. */
  tags: string[]
  /** Product price plus transaction fees, in dollars -- the price to show. */
  displayPrice: number
  /** The product price alone, in dollars. */
  basePrice: number
  /** Shipping per unit in dollars for a physical item, else null. */
  shippingPerUnit: number | null
  /** The pre-sale price, in dollars, when this product is discounted. */
  compareAtPrice: number | null
  currency: string
  inventory: number
  isPhysical: boolean
  sku: string | null
  status: string
  /** PUBLISHED or OUT_OF_STOCK: a draft has a page but does not belong in the index. */
  indexable: boolean
  /** Buyable now: a digital product always, a physical one with stock. */
  inStock: boolean
}

/**
 * Product statuses with a public, indexable page. Exported so the sitemap
 * selects exactly the products whose pages say they may be indexed -- a
 * sitemap listing a noindex page contradicts the page.
 */
export const INDEXABLE_PRODUCT_STATUSES = ['PUBLISHED', 'OUT_OF_STOCK'] as const

const INDEXABLE_STATUSES = new Set<string>(INDEXABLE_PRODUCT_STATUSES)

/**
 * The product behind `slug`, or null.
 *
 * Visibility is `readShopProduct`'s decision, not this module's: a published
 * product is public, an unpublished one is visible only to an admin or to its
 * own seller. That is why the viewer is resolved here rather than the row
 * being queried directly -- an SEO change should not quietly widen who can
 * see a draft listing.
 */
export async function publicProductView(slug: string): Promise<PublicProduct | null> {
  if (!/^[a-z0-9-]{1,120}$/i.test(slug)) return null

  const viewer = await currentCourseActor().catch(() => null)
  const row = await readShopProduct(
    slug,
    viewer ? { userId: viewer.userId, role: viewer.role } : null,
  ).catch(() => null)
  if (!row) return null

  const [priced] = await withDisplayPrices([row])
  const isPhysical = row.isPhysical !== false
  const salePrice = row.salePrice === null ? null : Number(row.salePrice)

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? '',
    longDescription: row.longDescription ?? null,
    category: row.category ?? '',
    images: parseProductList(row.images),
    tags: parseProductList(row.tags),
    displayPrice: priced.displayPrice,
    basePrice: priced.basePrice,
    shippingPerUnit: priced.shippingPerUnit,
    // Only a genuine discount: salePrice is the price being charged, so the
    // struck-through number is the original. Without a sale there is nothing
    // to strike through, and inventing one would be a false saving.
    compareAtPrice: salePrice !== null && salePrice > 0 ? Number(row.price) : null,
    currency: row.currency || 'USD',
    inventory: row.inventory ?? 0,
    isPhysical,
    sku: row.sku ?? null,
    status: row.status,
    indexable: INDEXABLE_STATUSES.has(row.status),
    inStock: !isPhysical || (row.inventory ?? 0) > 0,
  }
}
