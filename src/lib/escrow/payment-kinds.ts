/**
 * What every payment on this platform is, in one table.
 *
 * Pure: no database, no environment, no network, like money.ts. Both the
 * producer (stripe-gateway.ts) and the consumer (webhooks/stripe/route.ts)
 * read this, so a label and its routing cannot drift apart.
 *
 * Before this existed, `metadata.type` was an independent string literal on
 * each side. That is how professional training shipped tagged as a counseling
 * retainer: one hardcoded string served two different revenue types.
 */

/** Whose money this is once it settles. */
export type Settlement = 'PLATFORM' | 'COUNSELOR'

export interface PaymentKindSpec {
  /** Written to, and read back from, Stripe metadata. */
  metadataType: string
  /** Shown on checkout, receipts and Stripe's records. Never free text. */
  label: string
  /** Appended to the account descriptor prefix on card statements. */
  statementSuffix: string
  /** COUNSELOR settles through escrow to a connected account. PLATFORM does not. */
  settlement: Settlement
}

/**
 * Characters reserved for the Stripe account's own descriptor prefix.
 *
 * Stripe caps the composed prefix-plus-suffix at 22 characters. Reserving ten
 * keeps every suffix here safe against a prefix like "MYVOW" without needing
 * to know the exact dashboard value at build time.
 */
export const STATEMENT_PREFIX_BUDGET = 10

/**
 * metadataType values keep the strings already in use, so a checkout session
 * created before a deploy is still understood by the webhook after it.
 *
 * provider_training is the one exception and necessarily so: its current
 * string is 'counseling_retainer', which is the defect. Safe to change because
 * the branch it leaves behind already matches zero rows.
 *
 * Labels interpolate nothing. "MyVow sessions" rather than "MyVow sessions
 * (6)": the count says nothing about anyone's marriage, but an invariant that
 * forbids ALL interpolation is one a test can actually enforce.
 */
export const PAYMENT_KINDS = {
  counseling_session: {
    metadataType: 'counseling_escrow',
    label: 'MyVow session',
    statementSuffix: 'SESSION',
    settlement: 'COUNSELOR',
  },
  counseling_package: {
    metadataType: 'counseling_package',
    label: 'MyVow sessions',
    statementSuffix: 'SESSIONS',
    settlement: 'COUNSELOR',
  },
  counseling_retainer: {
    metadataType: 'counseling_retainer',
    label: 'MyVow monthly',
    statementSuffix: 'MONTHLY',
    settlement: 'COUNSELOR',
  },
  provider_training: {
    metadataType: 'provider_training',
    label: 'MyVow training',
    statementSuffix: 'TRAINING',
    settlement: 'PLATFORM',
  },
  course_enrollment: {
    metadataType: 'course_enrollment',
    label: 'MyVow course',
    statementSuffix: 'COURSE',
    settlement: 'PLATFORM',
  },
  shop_order: {
    metadataType: 'shop',
    label: 'MyVow order',
    statementSuffix: 'SHOP',
    settlement: 'PLATFORM',
  },
  ai_subscription: {
    metadataType: 'ai_subscription',
    label: 'MyVow chat',
    statementSuffix: 'AI',
    settlement: 'PLATFORM',
  },
  church_subscription: {
    metadataType: 'church_subscription',
    label: 'MyVow church',
    statementSuffix: 'CHURCH',
    settlement: 'PLATFORM',
  },
  // Slice 2 commerce-content: paid event tickets and promote-to-directory fees.
  event_ticket: {
    metadataType: 'event_ticket',
    label: 'MyVow event',
    statementSuffix: 'EVENT',
    settlement: 'PLATFORM',
  },
  promotion_fee: {
    metadataType: 'promotion_fee',
    label: 'MyVow listing',
    statementSuffix: 'LISTING',
    settlement: 'PLATFORM',
  },
  // Slice 25c: the admin-set fee to LIST a paid event or program. Platform
  // money; the listing itself is never named on the statement.
  listing_fee: {
    metadataType: 'listing_fee',
    label: 'MyVow listings',
    statementSuffix: 'LISTING',
    settlement: 'PLATFORM',
  },
  // Slice 11: a coach-authored course. The coach's money, less the platform's
  // take and the processor fee, credited to the coach's wallet when the sale
  // settles -- see src/lib/course-builder/sales.ts. The label never names the course.
  coach_course: {
    metadataType: 'coach_course',
    label: 'MyVow learning',
    statementSuffix: 'LEARNING',
    settlement: 'COUNSELOR',
  },
  // Slice 22c: a coach's own product package (a gig), mirroring coach_course:
  // gross less the platform take and the processor fee, transferred after the
  // buyer accepts and a refund hold -- see src/lib/coach-products/orders.ts.
  // The label never names the product: a title on a statement is a disclosure.
  coach_product: {
    metadataType: 'coach_product',
    label: 'MyVow service',
    statementSuffix: 'SERVICE',
    settlement: 'COUNSELOR',
  },
} as const satisfies Record<string, PaymentKindSpec>

export type PaymentKind = keyof typeof PAYMENT_KINDS

export function specFor(kind: PaymentKind): PaymentKindSpec {
  return PAYMENT_KINDS[kind]
}

const BY_METADATA_TYPE = new Map<string, PaymentKind>(
  (Object.keys(PAYMENT_KINDS) as PaymentKind[]).map((kind) => [
    PAYMENT_KINDS[kind].metadataType,
    kind,
  ])
)

/**
 * Reverse lookup for the webhook.
 *
 * Returns null rather than throwing: the caller decides what an unrecognised
 * payment means, and for a charge that has already succeeded the answer is to
 * log loudly and return 200, not to make Stripe retry forever.
 */
export function kindFromMetadataType(value: string | undefined | null): PaymentKind | null {
  if (!value) return null
  return BY_METADATA_TYPE.get(value) ?? null
}
