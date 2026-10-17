/**
 * Slice 25c: member- and coach-created program and event listings.
 *
 * One spine, as in Slice 2: the listing entity (an Event, or a ProgramListing)
 * plus the PromotionRequest that carries it through admin review and, for a
 * PAID listing, the listing fee. The owner's rule (2026-10-12):
 *
 *   - posting a FREE program/event is free: an admin approval puts it live;
 *   - posting a PAID one is paid: approval leaves it APPROVED until the
 *     admin-set ListingFee is paid, and the webhook puts it live.
 *
 * Every function is owner-scoped: another person's listing id is a 404, never
 * a 403, so ids are not an oracle.
 */
import type { Prisma, PromotionEntityType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { moderatePromotionRequest } from '@/lib/ai/agents'
import { slugify } from '@/lib/utils'
import {
  ListingInputError,
  assertDateOrder,
  listingSchema,
  normalisePrice,
  type ListingInput,
  type ListingType,
} from '@/lib/listings/input'

export class ListingError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'ListingError'
  }
}

/** Parse and validate raw input, turning every validation failure into a 400. */
export function parseListing(raw: unknown): ListingInput {
  const parsed = listingSchema.safeParse(raw)
  if (!parsed.success) throw new ListingError(400, parsed.error.issues[0]?.message ?? 'Invalid listing.')
  return parsed.data
}

function uniqueSlug(title: string): string {
  return `${slugify(title) || 'listing'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** One ticket tier, in the dollar units Event.ticketTiers has always used. */
function ticketTiersFor(priceCents: number, capacity?: number): string {
  return JSON.stringify([
    { name: 'General admission', price: priceCents / 100, ...(capacity ? { quantity: capacity } : {}) },
  ])
}

function eventData(input: Extract<ListingInput, { entityType: 'EVENT' }>, price: ReturnType<typeof normalisePrice>) {
  return {
    title: input.title,
    description: input.description,
    eventType: input.eventType,
    category: input.category ?? 'Community',
    startDate: new Date(input.startDate),
    endDate: new Date(input.endDate),
    timezone: input.timezone,
    location: input.location ?? null,
    capacity: input.capacity ?? null,
    isFree: price.isFree,
    ticketTiers: price.isFree ? null : ticketTiersFor(price.priceCents, input.capacity),
    featuredImage: input.imageUrl ?? null,
  }
}

function programData(input: Extract<ListingInput, { entityType: 'PROGRAM' }>, price: ReturnType<typeof normalisePrice>) {
  return {
    title: input.title,
    description: input.description,
    category: input.category ?? null,
    website: input.website ?? null,
    contactInfo: input.contactInfo ?? null,
    isFree: price.isFree,
    priceCents: price.priceCents,
    currency: price.currency,
    deliveryMode: input.deliveryMode ?? null,
    location: input.location ?? null,
    scheduleText: input.scheduleText ?? null,
    startDate: input.startDate ? new Date(input.startDate) : null,
    endDate: input.endDate ? new Date(input.endDate) : null,
    imageUrl: input.imageUrl ?? null,
  }
}

function validated(input: ListingInput) {
  try {
    assertDateOrder(input.startDate, input.endDate)
    return normalisePrice(input)
  } catch (e) {
    if (e instanceof ListingInputError) throw new ListingError(400, e.message)
    throw e
  }
}

/** The details snapshot shown in the admin queue: what was asked, never more. */
function detailsFor(input: ListingInput, price: ReturnType<typeof normalisePrice>): Prisma.InputJsonValue {
  return {
    title: input.title,
    description: input.description,
    category: input.category ?? null,
    isFree: price.isFree,
    priceCents: price.priceCents,
    currency: price.currency,
  }
}

/**
 * Create the DRAFT entity and its PENDING review request. The moderation agent
 * only leaves an advisory flag; it never blocks submission.
 */
export async function createListing(userId: string, raw: unknown) {
  const input = parseListing(raw)
  const price = validated(input)
  const moderation = await moderatePromotionRequest({ title: input.title, details: input.description })
  const slug = uniqueSlug(input.title)

  return prisma.$transaction(async (tx) => {
    let entityId: string
    if (input.entityType === 'EVENT') {
      const event = await tx.event.create({
        data: { ...eventData(input, price), slug, gallery: '[]', status: 'DRAFT', submittedByUserId: userId },
        select: { id: true },
      })
      entityId = event.id
    } else {
      const listing = await tx.programListing.create({
        data: { ...programData(input, price), slug, status: 'PENDING_APPROVAL', submittedByUserId: userId },
        select: { id: true },
      })
      entityId = listing.id
    }
    const promotion = await tx.promotionRequest.create({
      data: {
        userId,
        entityType: input.entityType,
        entityId,
        details: detailsFor(input, price),
        status: 'PENDING',
        moderationFlag: moderation.flagged ? moderation.reason ?? 'Flagged for review' : null,
      },
    })
    return { promotion, entityId }
  })
}

/** Load a listing request the caller owns, or 404. */
async function ownedRequest(userId: string, promotionId: string) {
  const promotion = await prisma.promotionRequest.findFirst({
    where: { id: promotionId, userId, entityType: { in: ['EVENT', 'PROGRAM'] } },
  })
  if (!promotion) throw new ListingError(404, 'Listing not found.')
  return promotion
}

/**
 * Edit a listing that is still with the reviewer or was sent back for
 * changes. Resubmits it for review. A live or paid-for listing cannot be
 * edited here: what an admin approved is what stays live.
 */
export async function updateListing(userId: string, promotionId: string, raw: unknown) {
  const promotion = await ownedRequest(userId, promotionId)
  if (promotion.status !== 'PENDING' && promotion.status !== 'CHANGES_REQUESTED') {
    throw new ListingError(409, 'Only a listing waiting for review or sent back for changes can be edited.')
  }
  const input = parseListing(raw)
  if (input.entityType !== promotion.entityType) throw new ListingError(400, 'A listing cannot change type.')
  const price = validated(input)
  const moderation = await moderatePromotionRequest({ title: input.title, details: input.description })

  return prisma.$transaction(async (tx) => {
    // Status precondition in the write itself, so a decision that lands
    // between the read above and here is never overwritten.
    const claimed = await tx.promotionRequest.updateMany({
      where: { id: promotion.id, status: { in: ['PENDING', 'CHANGES_REQUESTED'] } },
      data: {
        status: 'PENDING',
        details: detailsFor(input, price),
        adminNote: null,
        moderationFlag: moderation.flagged ? moderation.reason ?? 'Flagged for review' : null,
      },
    })
    if (claimed.count === 0) throw new ListingError(409, 'This listing was just reviewed. Reload and try again.')
    if (input.entityType === 'EVENT') {
      await tx.event.update({ where: { id: promotion.entityId }, data: eventData(input, price) })
    } else {
      await tx.programListing.update({
        where: { id: promotion.entityId },
        data: { ...programData(input, price), status: 'PENDING_APPROVAL' },
      })
    }
    return tx.promotionRequest.findUniqueOrThrow({ where: { id: promotion.id } })
  })
}

/** Is the listing behind this request a PAID one (so it owes a listing fee)? */
export async function isPaidListing(entityType: PromotionEntityType, entityId: string): Promise<boolean> {
  if (entityType === 'EVENT') {
    const e = await prisma.event.findUnique({ where: { id: entityId }, select: { isFree: true } })
    return e ? !e.isFree : false
  }
  if (entityType === 'PROGRAM') {
    const p = await prisma.programListing.findUnique({ where: { id: entityId }, select: { isFree: true } })
    return p ? !p.isFree : false
  }
  return false
}

/**
 * Put an approved listing live. Idempotent: the status precondition means a
 * second call (a redelivered webhook, a double click) changes nothing.
 * Returns whether this call did the transition.
 */
export async function publishListing(
  promotionId: string,
  from: ('PENDING' | 'APPROVED')[],
  extra: Prisma.PromotionRequestUpdateManyMutationInput = {}
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.promotionRequest.updateMany({
      where: { id: promotionId, status: { in: from } },
      data: { ...extra, status: 'LIVE' },
    })
    if (claimed.count === 0) return false
    const request = await tx.promotionRequest.findUniqueOrThrow({
      where: { id: promotionId },
      select: { entityType: true, entityId: true },
    })
    if (request.entityType === 'EVENT') {
      await tx.event.update({ where: { id: request.entityId }, data: { status: 'PUBLISHED' } })
    } else if (request.entityType === 'PROGRAM') {
      await tx.programListing.update({ where: { id: request.entityId }, data: { status: 'PUBLISHED' } })
    }
    return true
  })
}

export interface MyListing {
  id: string
  entityType: ListingType
  entityId: string
  status: string
  adminNote: string | null
  moderationFlag: string | null
  createdAt: Date
  listingFeeCents: number | null
  listingFeeCurrency: string | null
  entity: Record<string, unknown> | null
}

/** The caller's own event/program listings with their current entity data, newest first. */
export async function listMyListings(userId: string, type?: ListingType): Promise<MyListing[]> {
  const requests = await prisma.promotionRequest.findMany({
    where: { userId, entityType: type ? type : { in: ['EVENT', 'PROGRAM'] } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  const eventIds = requests.filter((r) => r.entityType === 'EVENT').map((r) => r.entityId)
  const programIds = requests.filter((r) => r.entityType === 'PROGRAM').map((r) => r.entityId)
  const [events, programs] = await Promise.all([
    eventIds.length
      ? prisma.event.findMany({
          where: { id: { in: eventIds } },
          select: {
            id: true, title: true, slug: true, description: true, eventType: true, category: true,
            startDate: true, endDate: true, timezone: true, location: true, capacity: true,
            isFree: true, ticketTiers: true, featuredImage: true, status: true, registeredCount: true,
          },
        })
      : [],
    programIds.length
      ? prisma.programListing.findMany({
          where: { id: { in: programIds } },
          select: {
            id: true, title: true, slug: true, description: true, category: true, website: true,
            contactInfo: true, isFree: true, priceCents: true, currency: true, deliveryMode: true,
            location: true, scheduleText: true, startDate: true, endDate: true, imageUrl: true, status: true,
          },
        })
      : [],
  ])
  const byId = new Map<string, Record<string, unknown>>()
  for (const e of events) byId.set(e.id, e)
  for (const p of programs) byId.set(p.id, p)

  return requests.map((r) => ({
    id: r.id,
    entityType: r.entityType as ListingType,
    entityId: r.entityId,
    status: r.status,
    adminNote: r.adminNote,
    moderationFlag: r.moderationFlag,
    createdAt: r.createdAt,
    listingFeeCents: r.listingFeeCents,
    listingFeeCurrency: r.listingFeeCurrency,
    entity: byId.get(r.entityId) ?? null,
  }))
}

// ---------------------------------------------------------------------------
// Listing fee (admin-set)
// ---------------------------------------------------------------------------

export async function activeListingFee(entityType: PromotionEntityType) {
  const fee = await prisma.listingFee.findUnique({ where: { entityType } })
  return fee && fee.isActive && fee.priceCents > 0 ? fee : null
}

export async function listListingFees() {
  return prisma.listingFee.findMany({ orderBy: { entityType: 'asc' } })
}

export async function setListingFee(
  adminUserId: string,
  input: { entityType: PromotionEntityType; priceCents: number; currency: string; isActive: boolean }
) {
  return prisma.listingFee.upsert({
    where: { entityType: input.entityType },
    create: { ...input, updatedByUserId: adminUserId },
    update: { priceCents: input.priceCents, currency: input.currency, isActive: input.isActive, updatedByUserId: adminUserId },
  })
}
