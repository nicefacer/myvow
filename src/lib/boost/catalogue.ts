/**
 * The boost catalogue: what can be boosted, and what each type means.
 *
 * Pure and database-free. The PRICES live in the BoostPricing table because
 * the admin owns them (global rule: no hard-coded fees in feature code); the
 * TYPES live here because adding one needs code -- a route that knows how to
 * stamp `boostedUntil` on that table and a reader that sorts by it. A boost
 * type with a price and no code behind it takes money and does nothing, which
 * is the failure this split prevents.
 *
 * Boosting is placement. Admission to a directory is a different thing and a
 * reviewed one -- that is PromotionRequest, which an admin approves before
 * anything is published. Boosting moves an already-published item up; it is
 * paid, unreviewed and time-boxed, and it can never put an unapproved item in
 * front of anyone.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/**
 * The entity types that can carry a boost.
 *
 * Each one maps to a table with a `boostedUntil` column and a reader that
 * orders by it. The owner's brief also names newsletters; there is no
 * newsletter model in the schema, so that is deferred rather than sold as a
 * price with nothing behind it.
 */
export const BOOST_ENTITY_TYPES = [
  'COACH_PROFILE',
  'BLOG_POST',
  'EVENT',
  'PROGRAM',
  'PRODUCT',
  'GROUP',
  'COACH_SERVICE',
] as const

export type BoostEntityType = (typeof BOOST_ENTITY_TYPES)[number]

export function isBoostEntityType(value: unknown): value is BoostEntityType {
  return typeof value === 'string' && (BOOST_ENTITY_TYPES as readonly string[]).includes(value)
}

export interface BoostTypeMeta {
  /** What an admin and a buyer call it. */
  label: string
  /** Where the boost shows up, in the buyer's terms. */
  placement: string
  /**
   * The Prisma model holding the `boostedUntil` column, as the delegate name.
   * Named here so the payment route's switch and this list cannot drift.
   */
  model:
    | 'coachProfile'
    | 'blogPost'
    | 'event'
    | 'programListing'
    | 'product'
    | 'group'
    | 'coachService'
  /** Which column holds a human-readable title, for the receipt. */
  titleField: 'displayName' | 'title' | 'name'
  /** Sensible starting price in whole currency units, and days. */
  suggestedPrice: number
  suggestedDurationDays: number
}

/**
 * Per-type metadata.
 *
 * `suggestedPrice` is a SEED, used only when an admin first creates the
 * catalogue row and shown as a placeholder in the editor. It is never read at
 * purchase time -- that reads BoostPricing, so an admin edit takes effect and
 * a code constant can never quietly override what the admin set.
 */
export const BOOST_TYPES: Record<BoostEntityType, BoostTypeMeta> = {
  COACH_PROFILE: {
    label: 'Coach profile',
    placement: 'Top of Meet your coach',
    model: 'coachProfile',
    titleField: 'displayName',
    suggestedPrice: 100,
    suggestedDurationDays: 30,
  },
  BLOG_POST: {
    label: 'Post or article',
    placement: 'Top of the blog',
    model: 'blogPost',
    titleField: 'title',
    suggestedPrice: 10,
    suggestedDurationDays: 7,
  },
  EVENT: {
    label: 'Event',
    placement: 'Top of the events directory',
    model: 'event',
    titleField: 'title',
    suggestedPrice: 25,
    suggestedDurationDays: 7,
  },
  PROGRAM: {
    label: 'Program',
    placement: 'Top of the programs directory',
    model: 'programListing',
    titleField: 'title',
    suggestedPrice: 100,
    suggestedDurationDays: 30,
  },
  PRODUCT: {
    label: 'Shop product',
    placement: 'Featured in MyVow Shopping',
    model: 'product',
    titleField: 'name',
    suggestedPrice: 15,
    suggestedDurationDays: 7,
  },
  GROUP: {
    label: 'Group',
    placement: 'Top of the groups directory',
    model: 'group',
    titleField: 'name',
    suggestedPrice: 20,
    suggestedDurationDays: 14,
  },
  COACH_SERVICE: {
    label: 'Service or gig',
    placement: 'Featured on the coach storefront',
    model: 'coachService',
    titleField: 'title',
    suggestedPrice: 30,
    suggestedDurationDays: 14,
  },
}

/**
 * Boost types the brief names but the schema cannot yet serve.
 *
 * Kept visible rather than dropped, so the gap is a documented decision
 * instead of something that looks forgotten. Nothing reads this at purchase
 * time; it exists to be shown in the admin editor as "not available yet".
 */
export const BOOST_TYPES_DEFERRED: readonly { key: string; label: string; why: string }[] = [
  {
    key: 'NEWSLETTER',
    label: 'Newsletter',
    why: 'There is no newsletter model in the schema yet, so there is nothing to boost.',
  },
]

/** The catalogue in admin/buyer display order. */
export function boostTypesInOrder(): { type: BoostEntityType; meta: BoostTypeMeta }[] {
  return BOOST_ENTITY_TYPES.map((type) => ({ type, meta: BOOST_TYPES[type] }))
}

/**
 * When a boost bought now would end.
 *
 * Takes `from` so the caller can pass the transaction's clock rather than
 * reading Date.now() twice and landing a row whose start and end disagree.
 */
export function boostEndsAt(durationDays: number, from: Date = new Date()): Date {
  const end = new Date(from.getTime())
  end.setUTCDate(end.getUTCDate() + durationDays)
  return end
}
