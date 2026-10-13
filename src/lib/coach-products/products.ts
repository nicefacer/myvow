/**
 * Repository for coach storefront products.
 *
 * Every mutation is scoped to the coach who owns the product's profile. Reads
 * for a product the caller does not own return null rather than throwing, and
 * the API layer turns that into a 404 — a coach must not even learn that
 * another coach's product id exists.
 *
 * CoachService and its escrow relations are never touched here.
 */

import { prisma } from '@/lib/prisma'
// The dependency-free error the route handle() maps -- not HttpError, whose
// module pulls next-auth into the Stripe webhook's import graph.
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import type {
  CoachProduct,
  CoachProductVisibility,
  CoachProductType,
  CoachPackageTier,
  CoachProductMediaKind,
  Prisma,
} from '@prisma/client'
import { slugify, uniqueSlug } from './slug'
import { PACKAGE_TIERS } from './enums'

/** Raised when a publish is attempted before the product is complete. */
export class ProductValidationError extends Error {
  constructor(
    message: string,
    readonly field: string
  ) {
    super(message)
    this.name = 'ProductValidationError'
  }
}

/** The coach profile that owns a caller's products, or null if they have none. */
export async function resolveOwnerProfile(
  userId: string
): Promise<{ id: string } | null> {
  return prisma.coachProfile.findUnique({ where: { userId }, select: { id: true } })
}

/** Create a draft product with a unique slug derived from its title. */
export async function createProduct(
  profileId: string,
  input: { productType: CoachProductType; title: string }
): Promise<CoachProduct> {
  const existing = await prisma.coachProduct.findMany({
    where: { profileId },
    select: { slug: true },
  })
  const slug = uniqueSlug(
    slugify(input.title),
    existing.map((p) => p.slug)
  )
  return prisma.coachProduct.create({
    data: {
      profileId,
      productType: input.productType,
      title: input.title,
      slug,
      description: '',
      visibility: 'DRAFT',
    },
  })
}

/** A product the caller owns, with all children, or null. */
export async function getOwnedProduct(profileId: string, productId: string) {
  const product = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    include: {
      packages: { orderBy: { sortOrder: 'asc' } },
      benefits: { orderBy: { sortOrder: 'asc' } },
      extras: { orderBy: { sortOrder: 'asc' } },
      faqs: { orderBy: { sortOrder: 'asc' } },
      media: { orderBy: { sortOrder: 'asc' }, include: { mediaObject: true } },
    },
  })
  return product
}

/** Every product a coach owns, newest first, for the dashboard list. */
export async function listProducts(profileId: string) {
  return prisma.coachProduct.findMany({
    where: { profileId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    include: {
      packages: { orderBy: { sortOrder: 'asc' } },
      _count: { select: { reviews: true } },
    },
  })
}

type ProductPatch = Partial<
  Pick<
    Prisma.CoachProductUncheckedUpdateInput,
    | 'title'
    | 'tagline'
    | 'category'
    | 'subcategory'
    | 'language'
    | 'description'
    | 'deliveryMethods'
    | 'productType'
    | 'heroMediaId'
    | 'metaTitle'
    | 'metaDescription'
    | 'bookingRequired'
    | 'timezone'
    | 'workingDays'
    | 'hoursStart'
    | 'hoursEnd'
    | 'sortOrder'
  >
>

/** Patch scalar fields of a product the caller owns. Returns null if not owner. */
export async function updateProduct(
  profileId: string,
  productId: string,
  patch: ProductPatch
): Promise<CoachProduct | null> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true },
  })
  if (!owned) return null
  return prisma.coachProduct.update({ where: { id: productId }, data: patch })
}

/** Delete a product the caller owns (children cascade). Returns false if not owner. */
export async function deleteProduct(profileId: string, productId: string): Promise<boolean> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true },
  })
  if (!owned) return false
  // A sold product is a financial record (CoachProductOrder restricts the
  // delete). Say so rather than letting the foreign key surface as a 500.
  const sold = await prisma.coachProductOrder.count({ where: { productId, status: { not: 'PENDING' } } })
  if (sold > 0) {
    throw new HttpError(409, 'This product has been bought, so it cannot be deleted. Unpublish it instead.')
  }
  await prisma.$transaction([
    // Abandoned checkouts never took money; they must not keep a product alive.
    prisma.coachProductOrder.deleteMany({ where: { productId, status: 'PENDING' } }),
    prisma.coachProduct.delete({ where: { id: productId } }),
  ])
  return true
}

export interface PackageInput {
  tier: CoachPackageTier
  name: string
  description?: string | null
  priceCents: number
  currency?: string
  sessionLengthMinutes?: number | null
  sessionCount?: number | null
  deliveryDays?: number | null
  emailSupport?: boolean
  resources?: string[]
  originalPriceCents?: number | null
  discountPercent?: number | null
  discountEndsAt?: Date | null
  couponCode?: string | null
}

/**
 * Replace a product's package set (1–3, one per tier). Rejects an empty set, a
 * set larger than three, a duplicate tier, or a negative price, so the invariant
 * the public page relies on holds at write time rather than being discovered on
 * render.
 */
export async function replacePackages(
  profileId: string,
  productId: string,
  packages: PackageInput[]
): Promise<boolean> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true },
  })
  if (!owned) return false

  if (packages.length < 1 || packages.length > 3) {
    throw new ProductValidationError('A product needs between one and three packages.', 'packages')
  }
  const tiers = new Set(packages.map((p) => p.tier))
  if (tiers.size !== packages.length) {
    throw new ProductValidationError('Each package must be a different tier.', 'packages')
  }
  for (const p of packages) {
    if (!Number.isInteger(p.priceCents) || p.priceCents < 0) {
      throw new ProductValidationError('Package price must be a whole, non-negative amount.', 'priceCents')
    }
  }

  // Upsert by tier rather than delete-and-recreate, so a package keeps its id
  // across edits: an order's packageId and a shared ?packageId= link both
  // still point at the same tier after the coach changes its price.
  const rows = packages.map((p, i) => ({
    tier: p.tier,
    data: {
        name: p.name,
        description: p.description ?? null,
        priceCents: p.priceCents,
        currency: p.currency ?? 'USD',
        sessionLengthMinutes: p.sessionLengthMinutes ?? null,
        sessionCount: p.sessionCount ?? null,
        deliveryDays: p.deliveryDays ?? null,
        emailSupport: p.emailSupport ?? false,
        resources: p.resources ?? [],
        originalPriceCents: p.originalPriceCents ?? null,
        discountPercent: p.discountPercent ?? null,
        discountEndsAt: p.discountEndsAt ?? null,
        couponCode: p.couponCode ?? null,
        sortOrder: i,
    },
  }))
  await prisma.$transaction([
    prisma.coachProductPackage.deleteMany({ where: { productId, tier: { notIn: rows.map((r) => r.tier) } } }),
    ...rows.map((r) =>
      prisma.coachProductPackage.upsert({
        where: { productId_tier: { productId, tier: r.tier } },
        create: { productId, tier: r.tier, ...r.data },
        update: r.data,
      })
    ),
  ])
  return true
}

/** Replace an ordered simple-text child collection (benefits, faqs, extras). */
export async function replaceBenefits(
  profileId: string,
  productId: string,
  benefits: string[]
): Promise<boolean> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true },
  })
  if (!owned) return false
  const clean = benefits.map((t) => t.trim()).filter(Boolean)
  await prisma.$transaction([
    prisma.coachProductBenefit.deleteMany({ where: { productId } }),
    prisma.coachProductBenefit.createMany({
      data: clean.map((text, i) => ({ productId, text, sortOrder: i })),
    }),
  ])
  return true
}

export interface FaqInput {
  question: string
  answer: string
}

export async function replaceFaqs(
  profileId: string,
  productId: string,
  faqs: FaqInput[]
): Promise<boolean> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true },
  })
  if (!owned) return false
  const clean = faqs
    .map((f) => ({ question: f.question.trim(), answer: f.answer.trim() }))
    .filter((f) => f.question && f.answer)
  await prisma.$transaction([
    prisma.coachProductFaq.deleteMany({ where: { productId } }),
    prisma.coachProductFaq.createMany({
      data: clean.map((f, i) => ({ productId, question: f.question, answer: f.answer, sortOrder: i })),
    }),
  ])
  return true
}

export interface ExtraInput {
  title: string
  priceCents: number
  currency?: string
}

export async function replaceExtras(
  profileId: string,
  productId: string,
  extras: ExtraInput[]
): Promise<boolean> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true },
  })
  if (!owned) return false
  for (const e of extras) {
    if (!Number.isInteger(e.priceCents) || e.priceCents < 0) {
      throw new ProductValidationError('Extra price must be a whole, non-negative amount.', 'priceCents')
    }
  }
  const clean = extras.filter((e) => e.title.trim())
  await prisma.$transaction([
    prisma.coachProductExtra.deleteMany({ where: { productId } }),
    prisma.coachProductExtra.createMany({
      data: clean.map((e, i) => ({
        productId,
        title: e.title.trim(),
        priceCents: e.priceCents,
        currency: e.currency ?? 'USD',
        sortOrder: i,
      })),
    }),
  ])
  return true
}

/** Map a MediaObject content type to the product media kind. */
export function mediaKindForContentType(contentType: string): CoachProductMediaKind {
  const ct = contentType.toLowerCase()
  if (ct.startsWith('image/')) return 'IMAGE'
  if (ct.startsWith('video/')) return 'VIDEO'
  if (ct.startsWith('audio/')) return 'AUDIO'
  return 'PDF'
}

/**
 * Record a completed upload as product media. The MediaObject must be READY,
 * owned by the caller, and scoped to this product — so a coach cannot attach
 * another coach's file, or a half-finished upload, to their storefront.
 */
export async function attachMedia(
  profileId: string,
  productId: string,
  input: { mediaObjectId: string; caption?: string | null }
): Promise<{ id: string } | null> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true, profile: { select: { userId: true } } },
  })
  if (!owned) return null

  const media = await prisma.mediaObject.findUnique({
    where: { id: input.mediaObjectId },
    select: { ownerUserId: true, purpose: true, scopeId: true, status: true, contentType: true },
  })
  if (
    !media ||
    media.ownerUserId !== owned.profile.userId ||
    media.scopeId !== productId ||
    !media.purpose.startsWith('coach-product-') ||
    media.status !== 'READY'
  ) {
    throw new ProductValidationError('That upload cannot be attached to this product.', 'media')
  }

  const count = await prisma.coachProductMedia.count({ where: { productId } })
  const row = await prisma.coachProductMedia.create({
    data: {
      productId,
      mediaObjectId: input.mediaObjectId,
      kind: mediaKindForContentType(media.contentType),
      caption: input.caption ?? null,
      sortOrder: count,
    },
    select: { id: true },
  })
  return row
}

/** Detach a product media row the caller owns. Returns false if not owner. */
export async function removeMedia(
  profileId: string,
  productId: string,
  mediaRowId: string
): Promise<boolean> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true, heroMediaId: true },
  })
  if (!owned) return false
  const row = await prisma.coachProductMedia.findFirst({
    where: { id: mediaRowId, productId },
    select: { id: true },
  })
  if (!row) return false
  await prisma.$transaction(async (tx) => {
    await tx.coachProductMedia.delete({ where: { id: mediaRowId } })
    if (owned.heroMediaId === mediaRowId) {
      await tx.coachProduct.update({ where: { id: productId }, data: { heroMediaId: null } })
    }
  })
  return true
}

/** Set (or clear) the hero image. The row must belong to the product. */
export async function setHeroMedia(
  profileId: string,
  productId: string,
  mediaRowId: string | null
): Promise<boolean> {
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true },
  })
  if (!owned) return false
  if (mediaRowId) {
    const row = await prisma.coachProductMedia.findFirst({
      where: { id: mediaRowId, productId },
      select: { id: true },
    })
    if (!row) return false
  }
  await prisma.coachProduct.update({ where: { id: productId }, data: { heroMediaId: mediaRowId } })
  return true
}

/**
 * Flip a product to PUBLISHED after checking it is complete enough to show:
 * a title, a description, and at least one package with a price. Throws
 * ProductValidationError (which the API turns into a 422) otherwise. Returns
 * null if the caller does not own the product.
 */
export async function publishProduct(
  profileId: string,
  productId: string
): Promise<CoachProduct | null> {
  const product = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    include: { packages: { select: { priceCents: true } } },
  })
  if (!product) return null

  if (!product.title.trim()) {
    throw new ProductValidationError('Add a title before publishing.', 'title')
  }
  if (!product.description.trim()) {
    throw new ProductValidationError('Add a description before publishing.', 'description')
  }
  if (product.packages.length === 0) {
    throw new ProductValidationError('Add at least one package before publishing.', 'packages')
  }

  return prisma.coachProduct.update({
    where: { id: productId },
    data: { visibility: 'PUBLISHED' as CoachProductVisibility },
  })
}

/** Set a product's visibility directly (draft / private toggle from the list). */
export async function setVisibility(
  profileId: string,
  productId: string,
  visibility: CoachProductVisibility
): Promise<CoachProduct | null> {
  if (visibility === 'PUBLISHED') return publishProduct(profileId, productId)
  const owned = await prisma.coachProduct.findFirst({
    where: { id: productId, profileId },
    select: { id: true },
  })
  if (!owned) return null
  return prisma.coachProduct.update({ where: { id: productId }, data: { visibility } })
}

/** Exported for the API layer's package tier validation. */
export { PACKAGE_TIERS }
