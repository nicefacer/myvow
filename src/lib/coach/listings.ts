/**
 * A coach's own directory listings: programs and events.
 *
 * The owner's rule: "program submit/post is free if it is a free program but
 * paid if it is a paid program", and the same for events. So the fee is a
 * property of the LISTING'S OWN pricing, not a flat tax on submitting, and the
 * free path must never touch a payment step at all.
 *
 * ORDER MATTERS. Review comes first, payment second, publication last. Taking
 * money for a listing that is then rejected is the worst available ordering,
 * so the fee falls due on APPROVAL and not on submission -- which is already
 * how PromotionRequest is built (PENDING -> APPROVED -> PAID -> LIVE). This
 * module uses that machine rather than inventing a parallel one; a free
 * listing simply skips its PAID step.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { PromotionStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PROMOTION_FEE_TIERS } from '@/lib/pricing/promotion-fees'

export class ListingError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'ListingError'
  }
}

export const TITLE_MAX = 160
export const DESCRIPTION_MAX = 5000

export type ListingKind = 'PROGRAM' | 'EVENT'

export interface ListingRow {
  id: string
  kind: ListingKind
  title: string
  slug: string
  description: string
  category: string | null
  /** The listing's own status, in its own table's vocabulary. */
  status: string
  isFree: boolean
  priceLabel: string | null
  /** The review request's status, when one exists. */
  promotionStatus: PromotionStatus | null
  promotionRequestId: string | null
  adminNote: string | null
  moderationFlag: string | null
  /** True when a fee is owed before this can go live. */
  feeDue: boolean
  boostedUntil: string | null
  createdAt: string
  /** Where this appears publicly once live. Null until it is. */
  publicHref: string | null
  startDate: string | null
}

/**
 * A slug that will not collide, derived from the title.
 *
 * The random suffix is not decoration: two coaches submitting "Marriage
 * Restoration" in the same week is the expected case, not an edge one, and
 * `slug` is @unique on both tables.
 */
export function listingSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  const suffix = Math.random().toString(36).slice(2, 8)
  return `${base || 'listing'}-${suffix}`
}

/** Money for display. Minor units in, never a float round trip. */
export function formatMinor(priceCents: number, currency: string): string {
  const major = (priceCents / 100).toFixed(2)
  return `${currency} ${major}`
}

/**
 * Is a fee owed on this listing before it can be published?
 *
 * The whole rule, in one place: a free listing never owes one, and a paid
 * listing owes one once it has been approved. Before approval nothing is owed,
 * because nothing has been agreed to publish.
 */
export function feeIsDue(input: {
  isFree: boolean
  promotionStatus: PromotionStatus | null
}): boolean {
  if (input.isFree) return false
  return input.promotionStatus === 'APPROVED'
}

/** The tiers a paid listing may choose from, for the coach-facing page. */
export function feeTierOptions() {
  return Object.entries(PROMOTION_FEE_TIERS).map(([key, tier]) => ({
    tier: key,
    amount: tier.amount,
    boostDays: tier.boostDays,
    label: tier.label,
  }))
}

// ------------------------------------------------------------------- reading

type PromotionIndex = Map<
  string,
  { id: string; status: PromotionStatus; adminNote: string | null; moderationFlag: string | null }
>

/**
 * The newest promotion request per entity id.
 *
 * Newest, because a listing can be rejected and resubmitted, and the stale
 * request's REJECTED status would otherwise be the one shown next to a listing
 * that is now pending again.
 */
async function promotionsFor(
  entityType: ListingKind,
  entityIds: string[]
): Promise<PromotionIndex> {
  if (entityIds.length === 0) return new Map()
  const rows = await prisma.promotionRequest.findMany({
    where: { entityType, entityId: { in: entityIds } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, entityId: true, status: true, adminNote: true, moderationFlag: true },
  })
  const index: PromotionIndex = new Map()
  for (const row of rows) {
    if (index.has(row.entityId)) continue
    index.set(row.entityId, {
      id: row.id,
      status: row.status,
      adminNote: row.adminNote,
      moderationFlag: row.moderationFlag,
    })
  }
  return index
}

export async function listCoachPrograms(userId: string): Promise<ListingRow[]> {
  const rows = await prisma.programListing.findMany({
    where: { submittedByUserId: userId },
    orderBy: { createdAt: 'desc' },
  })
  const promotions = await promotionsFor(
    'PROGRAM',
    rows.map((row) => row.id)
  )

  return rows.map((row) => {
    const promotion = promotions.get(row.id) ?? null
    return {
      id: row.id,
      kind: 'PROGRAM' as const,
      title: row.title,
      slug: row.slug,
      description: row.description,
      category: row.category,
      status: row.status,
      isFree: row.isFree,
      priceLabel: row.isFree ? null : formatMinor(row.priceCents, row.currency),
      promotionStatus: promotion?.status ?? null,
      promotionRequestId: promotion?.id ?? null,
      adminNote: promotion?.adminNote ?? null,
      moderationFlag: promotion?.moderationFlag ?? null,
      feeDue: feeIsDue({ isFree: row.isFree, promotionStatus: promotion?.status ?? null }),
      boostedUntil: row.boostedUntil?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      publicHref: row.status === 'PUBLISHED' ? '/programs' : null,
      startDate: null,
    }
  })
}

export async function listCoachEvents(userId: string): Promise<ListingRow[]> {
  const rows = await prisma.event.findMany({
    where: { submittedByUserId: userId },
    orderBy: { createdAt: 'desc' },
  })
  const promotions = await promotionsFor(
    'EVENT',
    rows.map((row) => row.id)
  )

  return rows.map((row) => {
    const promotion = promotions.get(row.id) ?? null
    return {
      id: row.id,
      kind: 'EVENT' as const,
      title: row.title,
      slug: row.slug,
      description: row.description,
      category: row.category,
      status: row.status,
      isFree: row.isFree,
      // Event prices live in the free-text `ticketTiers` JSON string, so there
      // is no single number to render. Saying "ticketed" is honest; parsing
      // that blob to invent a headline price is not.
      priceLabel: row.isFree ? null : 'Ticketed',
      promotionStatus: promotion?.status ?? null,
      promotionRequestId: promotion?.id ?? null,
      adminNote: promotion?.adminNote ?? null,
      moderationFlag: promotion?.moderationFlag ?? null,
      feeDue: feeIsDue({ isFree: row.isFree, promotionStatus: promotion?.status ?? null }),
      boostedUntil: row.boostedUntil?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      publicHref: row.status === 'PUBLISHED' ? `/events/${row.slug}` : null,
      startDate: row.startDate.toISOString(),
    }
  })
}

// ------------------------------------------------------------------- writing

export interface ProgramInput {
  title: string
  description: string
  category?: string | null
  website?: string | null
  contactInfo?: string | null
  isFree: boolean
  priceCents?: number
  currency?: string
}

export interface EventInput {
  title: string
  description: string
  category: string
  eventType: 'WORKSHOP' | 'SEMINAR' | 'CONFERENCE' | 'RETREAT' | 'WEBINAR' | 'COMMUNITY_EVENT'
  startDate: Date
  endDate: Date
  location?: string | null
  capacity?: number | null
  isFree: boolean
  ticketTiers?: string | null
}

function requireText(value: string, field: string, max: number): string {
  const trimmed = value?.trim() ?? ''
  if (!trimmed) throw new ListingError(400, `${field} is required.`)
  if (trimmed.length > max) throw new ListingError(400, `${field} is too long.`)
  return trimmed
}

/**
 * A paid listing must carry a price.
 *
 * "Paid" with no amount is the state that would reach checkout with nothing to
 * charge, so it is refused at the door rather than discovered later.
 */
function priceFor(input: ProgramInput): { priceCents: number; currency: string } {
  if (input.isFree) return { priceCents: 0, currency: input.currency?.trim() || 'USD' }
  const cents = Math.round(Number(input.priceCents))
  if (!Number.isFinite(cents) || cents <= 0) {
    throw new ListingError(400, 'A paid program needs a price above zero.')
  }
  return { priceCents: cents, currency: input.currency?.trim() || 'USD' }
}

/**
 * Creates a DRAFT program and the PENDING review request for it, in one
 * transaction.
 *
 * One transaction because the two halves are useless apart: a listing with no
 * request is invisible to the review queue and sits as a draft nobody will
 * ever look at, which reads to the coach as a submission that vanished.
 */
export async function createProgramListing(userId: string, input: ProgramInput) {
  const title = requireText(input.title, 'A title', TITLE_MAX)
  const description = requireText(input.description, 'A description', DESCRIPTION_MAX)
  const { priceCents, currency } = priceFor(input)

  return prisma.$transaction(async (tx) => {
    const listing = await tx.programListing.create({
      data: {
        submittedByUserId: userId,
        title,
        slug: listingSlug(title),
        description,
        category: input.category?.trim() || null,
        website: input.website?.trim() || null,
        contactInfo: input.contactInfo?.trim() || null,
        isFree: input.isFree,
        priceCents,
        currency,
        status: 'PENDING_APPROVAL',
      },
    })
    const promotion = await tx.promotionRequest.create({
      data: {
        userId,
        entityType: 'PROGRAM',
        entityId: listing.id,
        details: { title, description, category: input.category?.trim() || null },
        status: 'PENDING',
      },
    })
    return { listing, promotion }
  })
}

export async function createEventListing(userId: string, input: EventInput) {
  const title = requireText(input.title, 'A title', TITLE_MAX)
  const description = requireText(input.description, 'A description', DESCRIPTION_MAX)
  const category = requireText(input.category, 'A category', 120)

  if (!(input.startDate instanceof Date) || Number.isNaN(input.startDate.getTime())) {
    throw new ListingError(400, 'A valid start date is required.')
  }
  if (!(input.endDate instanceof Date) || Number.isNaN(input.endDate.getTime())) {
    throw new ListingError(400, 'A valid end date is required.')
  }
  if (input.endDate.getTime() < input.startDate.getTime()) {
    throw new ListingError(400, 'The event cannot end before it starts.')
  }

  return prisma.$transaction(async (tx) => {
    const event = await tx.event.create({
      data: {
        submittedByUserId: userId,
        title,
        slug: listingSlug(title),
        description,
        category,
        eventType: input.eventType,
        startDate: input.startDate,
        endDate: input.endDate,
        location: input.location?.trim() || null,
        capacity: input.capacity ?? null,
        isFree: input.isFree,
        ticketTiers: input.isFree ? null : input.ticketTiers?.trim() || null,
        // `gallery` is a non-null String on Event with no default, so it has
        // to be given one here or the insert fails.
        gallery: '',
        status: 'PENDING_APPROVAL',
      },
    })
    const promotion = await tx.promotionRequest.create({
      data: {
        userId,
        entityType: 'EVENT',
        entityId: event.id,
        details: { title, description, category },
        status: 'PENDING',
      },
    })
    return { listing: event, promotion }
  })
}
