/**
 * Slice 25c: validation for a coach's (or any member's) program and event
 * listings. Pure: zod and arithmetic only, safe to unit test and to share with
 * the form.
 *
 * Money is integer minor units everywhere on the platform. The form sends a
 * decimal price string ("49.99") because that is what a person types; it is
 * converted here, once, with string arithmetic rather than float maths so
 * 0.1 + 0.2 never becomes a price.
 */
import { z } from 'zod'

export const LISTING_TYPES = ['EVENT', 'PROGRAM'] as const
export type ListingType = (typeof LISTING_TYPES)[number]

export const DELIVERY_MODES = ['ONLINE', 'IN_PERSON', 'HYBRID'] as const
export type DeliveryMode = (typeof DELIVERY_MODES)[number]

export const EVENT_TYPES = ['WORKSHOP', 'SEMINAR', 'CONFERENCE', 'RETREAT', 'WEBINAR', 'COMMUNITY_EVENT'] as const

/** A paid listing must cost at least this much: below it is almost always a typo. */
export const MIN_PAID_PRICE_CENTS = 100
/** And at most this, for the same reason in the other direction. */
export const MAX_PRICE_CENTS = 1_000_000_00

/**
 * "49.99" -> 4999. Accepts up to two decimal places and no sign, separators or
 * currency symbols. Returns null for anything it cannot read exactly.
 */
export function parsePriceToCents(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const text = typeof raw === 'number' ? raw.toString() : raw.trim()
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null
  const [whole, frac = ''] = text.split('.')
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'))
}

export function formatCents(cents: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100)
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`
  }
}

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .url()
  .refine((u) => /^https:\/\//i.test(u), 'Use an https:// address.')

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined))

const isoDate = z
  .string()
  .trim()
  .min(1)
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid date and time.')

const pricing = {
  /** Defaults to free, so an older client that never sends it lists for free. */
  isFree: z.boolean().default(true),
  /** Decimal string as typed, e.g. "49.99". Required when isFree is false. */
  price: z.union([z.string(), z.number()]).optional(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code.')
    .default('USD'),
}

const common = {
  title: z.string().trim().min(3, 'A title needs at least 3 characters.').max(200),
  description: z.string().trim().min(10, 'Describe it in at least 10 characters.').max(5000),
  category: optionalText(80),
  imageUrl: httpsUrl.optional().or(z.literal('').transform(() => undefined)),
  ...pricing,
}

export const eventListingSchema = z.object({
  entityType: z.literal('EVENT'),
  ...common,
  eventType: z.enum(EVENT_TYPES).default('COMMUNITY_EVENT'),
  startDate: isoDate,
  endDate: isoDate,
  timezone: z.string().trim().min(1).max(64).default('UTC'),
  location: optionalText(300),
  capacity: z.coerce.number().int().min(1).max(100_000).optional(),
})

export const programListingSchema = z.object({
  entityType: z.literal('PROGRAM'),
  ...common,
  deliveryMode: z.enum(DELIVERY_MODES).optional(),
  location: optionalText(300),
  scheduleText: optionalText(200),
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
  website: httpsUrl.optional().or(z.literal('').transform(() => undefined)),
  contactInfo: optionalText(300),
})

export const listingSchema = z.discriminatedUnion('entityType', [eventListingSchema, programListingSchema])
export type ListingInput = z.infer<typeof listingSchema>

export interface NormalisedPrice {
  isFree: boolean
  priceCents: number
  currency: string
}

export class ListingInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ListingInputError'
  }
}

/**
 * Resolve the price the participant pays. Free means 0, always; paid needs a
 * readable price within bounds. Throws ListingInputError with a message the
 * form can show as-is.
 */
export function normalisePrice(input: { isFree: boolean; price?: string | number; currency: string }): NormalisedPrice {
  if (input.isFree) return { isFree: true, priceCents: 0, currency: input.currency }
  const cents = parsePriceToCents(input.price ?? null)
  if (cents === null) throw new ListingInputError('Enter the price as a number, for example 49.99.')
  if (cents < MIN_PAID_PRICE_CENTS) {
    throw new ListingInputError(`A paid listing must cost at least ${formatCents(MIN_PAID_PRICE_CENTS, input.currency)}. Mark it free instead.`)
  }
  if (cents > MAX_PRICE_CENTS) throw new ListingInputError('That price is too high. Check it and try again.')
  return { isFree: false, priceCents: cents, currency: input.currency }
}

/** End must not be before start. Both optional for programs. */
export function assertDateOrder(start?: string, end?: string): void {
  if (!start || !end) return
  if (Date.parse(end) < Date.parse(start)) throw new ListingInputError('The end date must be after the start date.')
}

/**
 * Whether an approved listing goes live immediately or waits for its listing
 * fee. The owner's rule (2026-10-12): posting a FREE program or event is
 * free; posting a PAID one is paid.
 */
export function statusAfterApproval(isPaid: boolean): 'LIVE' | 'APPROVED' {
  return isPaid ? 'APPROVED' : 'LIVE'
}
