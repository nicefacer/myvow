/**
 * The price a buyer sees for a shop product (Slice 23, owner decision): the
 * product price plus transaction fees (admin fee + processing), for one unit
 * bought on its own. Shipping is shown separately; tax is added at checkout
 * where it applies.
 *
 * Attached to every product an API returns, so all four shop surfaces (the
 * public shop and the client, staff and ambassador dashboards) show the same
 * number from one calculation.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { activeShopFee } from './orders'
import { adminFeePerUnit, displayPriceCents, processingRate, toCents, type ShopFee } from './pricing'

export type PriceDisplay = {
  /** The product price alone, in dollars (what the seller receives). */
  basePrice: number
  /** Product price + transaction fees, in dollars: the price to show. */
  displayPrice: number
  /** Transaction fees in dollars (admin fee + processing). */
  transactionFees: number
  /** Shipping per unit in dollars for a physical item, else null. */
  shippingPerUnit: number | null
}

export function priceDisplay(
  product: { price: unknown; salePrice?: unknown; isPhysical?: boolean; shippingCents?: number | null },
  fee: ShopFee | null,
  env: NodeJS.ProcessEnv = process.env
): PriceDisplay {
  const base = toCents(product.salePrice ?? product.price)
  const display = base > 0 ? displayPriceCents(base, fee, processingRate(env)) : 0
  return {
    basePrice: base / 100,
    displayPrice: display / 100,
    transactionFees: (display - base) / 100,
    shippingPerUnit: product.isPhysical ? (product.shippingCents ?? 0) / 100 : null,
  }
}

/** Decorates products with their display prices, reading the admin fee once. */
export async function withDisplayPrices<T extends { price: unknown; salePrice?: unknown; isPhysical?: boolean; shippingCents?: number | null }>(
  products: T[]
): Promise<(T & PriceDisplay)[]> {
  const fee = await activeShopFee()
  return products.map((p) => ({ ...p, ...priceDisplay(p, fee) }))
}

export { adminFeePerUnit }
