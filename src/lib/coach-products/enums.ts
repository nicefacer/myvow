/**
 * String-validated enums for coach storefront products.
 *
 * Prisma owns the enums that are columns (product type, visibility, tier, media
 * kind). Delivery methods are stored as a `String[]`, so their allowed values
 * live here and are validated at the API boundary — a free-form array column
 * with no guard is exactly the kind of thing that lets junk into a public page.
 */

export const DELIVERY_METHODS = [
  'ZOOM',
  'GOOGLE_MEET',
  'PHONE',
  'WHATSAPP',
  'TELEGRAM',
  'IN_PERSON',
  'RECORDED',
  'DOWNLOAD',
] as const

export type DeliveryMethod = (typeof DELIVERY_METHODS)[number]

export function isDeliveryMethod(value: unknown): value is DeliveryMethod {
  return typeof value === 'string' && (DELIVERY_METHODS as readonly string[]).includes(value)
}

/** Human labels for the delivery methods, for the wizard and public page. */
export const DELIVERY_METHOD_LABEL: Record<DeliveryMethod, string> = {
  ZOOM: 'Zoom',
  GOOGLE_MEET: 'Google Meet',
  PHONE: 'Phone call',
  WHATSAPP: 'WhatsApp',
  TELEGRAM: 'Telegram',
  IN_PERSON: 'In person',
  RECORDED: 'Recorded course',
  DOWNLOAD: 'Downloadable files',
}

/** Product types, mirrored from the Prisma `CoachProductType` enum. */
export const PRODUCT_TYPES = [
  'ONE_ON_ONE',
  'GROUP',
  'COURSE',
  'WEBINAR',
  'WORKBOOK',
  'SUBSCRIPTION',
  'PACKAGE',
  'CUSTOM',
] as const

export type ProductType = (typeof PRODUCT_TYPES)[number]

export function isProductType(value: unknown): value is ProductType {
  return typeof value === 'string' && (PRODUCT_TYPES as readonly string[]).includes(value)
}

export const PRODUCT_TYPE_LABEL: Record<ProductType, string> = {
  ONE_ON_ONE: 'One-on-One Counselling',
  GROUP: 'Group Session',
  COURSE: 'Online Course',
  WEBINAR: 'Webinar',
  WORKBOOK: 'Digital Workbook',
  SUBSCRIPTION: 'Subscription Program',
  PACKAGE: 'Coaching Package',
  CUSTOM: 'Custom Service',
}

/** A digital product type hides the availability calendar (spec step 7). */
export function isDigitalProductType(type: ProductType): boolean {
  return type === 'COURSE' || type === 'WORKBOOK'
}

export const PACKAGE_TIERS = ['BASIC', 'STANDARD', 'PREMIUM'] as const
export type PackageTier = (typeof PACKAGE_TIERS)[number]

/** Sort weight so BASIC < STANDARD < PREMIUM regardless of insertion order. */
export const TIER_ORDER: Record<PackageTier, number> = {
  BASIC: 0,
  STANDARD: 1,
  PREMIUM: 2,
}
