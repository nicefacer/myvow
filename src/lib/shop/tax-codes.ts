/**
 * Stripe Tax product tax codes for the shop (Slice 23).
 *
 * Many US states tax digital goods, and they tax them BY CATEGORY (books,
 * audio, video, other electronically supplied goods), so Stripe Tax needs each
 * product's category to charge the right rate in the right state. Every id here
 * was copied from Stripe's published list (docs.stripe.com/tax/tax-codes) on
 * 2026-10-14; ids are opaque and must never be guessed or built from parts.
 *
 * Choosing a category is a classification of the product, not a legal ruling
 * on what is taxable where -- Stripe applies each state's rules to it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const SHOP_TAX_CODES = [
  { id: 'txcd_10302000', label: 'Digital book (PDF, ePub) to keep', kind: 'digital' },
  { id: 'txcd_10401100', label: 'Digital audio to keep (teaching, music)', kind: 'digital' },
  { id: 'txcd_10301000', label: 'Audiobook', kind: 'digital' },
  { id: 'txcd_10402100', label: 'Digital video to keep', kind: 'digital' },
  { id: 'txcd_10501000', label: 'Digital images or printables to keep', kind: 'digital' },
  { id: 'txcd_10000000', label: 'Other digital product', kind: 'digital' },
  { id: 'txcd_99999999', label: 'Physical goods', kind: 'physical' },
] as const

export type ShopTaxCode = (typeof SHOP_TAX_CODES)[number]['id']

/** Stripe's code for a shipping charge on physical goods. */
export const SHIPPING_TAX_CODE = 'txcd_92010001'

export function isShopTaxCode(value: unknown): value is ShopTaxCode {
  return typeof value === 'string' && SHOP_TAX_CODES.some((c) => c.id === value)
}

/** The ids a seller may choose for a digital product; admins may also choose physical. */
export const DIGITAL_TAX_CODE_IDS = SHOP_TAX_CODES.filter((c) => c.kind === 'digital').map((c) => c.id) as [ShopTaxCode, ...ShopTaxCode[]]
export const ALL_TAX_CODE_IDS = SHOP_TAX_CODES.map((c) => c.id) as [ShopTaxCode, ...ShopTaxCode[]]

/**
 * The code to send Stripe for a product: its own, or a sensible default from
 * what it is. Physical goods are always tangible goods.
 */
export function taxCodeFor(product: { isPhysical: boolean; taxCode: string | null }): ShopTaxCode {
  if (product.isPhysical) return 'txcd_99999999'
  if (isShopTaxCode(product.taxCode) && product.taxCode !== 'txcd_99999999') return product.taxCode
  return 'txcd_10000000'
}

/** A default category from the uploaded file's type, so most sellers need not choose. */
export function taxCodeForFileType(contentType: string): ShopTaxCode {
  if (contentType === 'application/pdf' || contentType === 'application/epub+zip') return 'txcd_10302000'
  if (contentType.startsWith('audio/')) return 'txcd_10401100'
  if (contentType.startsWith('video/')) return 'txcd_10402100'
  if (contentType.startsWith('image/')) return 'txcd_10501000'
  return 'txcd_10000000'
}
