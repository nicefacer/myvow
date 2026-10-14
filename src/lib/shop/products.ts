/**
 * Who may list, edit and remove shop products (Slice 23). The one place the
 * shop's multi-tenant rules live:
 *
 * - Sellers are coaches, staff, ambassadors (VOLUNTEER) and admins.
 * - An admin's listing is MyVow's own (sellerUserId NULL) and may be physical
 *   or digital, with an admin-set shipping charge.
 * - Every other seller lists DIGITAL products only, owned by them, and each
 *   listing (and each later edit of a live one) waits for admin approval.
 * - A seller reaches only their own products; another seller's is a 404,
 *   never a 403, so a product id is not an oracle.
 *
 * Before this, POST /api/products took no sign-in at all, and PUT/DELETE on
 * /api/products/[slug] let anyone rewrite or archive any product.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma, Role } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { slugify } from '@/lib/utils'
import { ALL_TAX_CODE_IDS, DIGITAL_TAX_CODE_IDS, taxCodeForFileType } from './tax-codes'

export type ShopActor = { userId: string; role: Role }

export function canSellInShop(role: Role): boolean {
  return role === 'COACH' || role === 'STAFF' || role === 'VOLUNTEER' || role === 'ADMIN' || role === 'SUPER_ADMIN'
}

/** Admins list for MyVow itself, and may list physical goods. */
export function isShopAdmin(role: Role): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN'
}

const money = z.coerce.number().min(0.5).max(100_000)

/**
 * A product picture: an https address, or one of MyVow's own uploads
 * (/api/media/objects/<id>), which is what the site's image policy allows
 * everywhere it renders.
 */
const imageRef = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => /^https:\/\/\S+$/.test(v) || /^\/api\/media\/objects\/[0-9a-f-]{36}$/i.test(v), {
    message: 'An image must be an https address or an uploaded picture.',
  })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const baseFields = {
  name: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(500),
  longDescription: z.string().trim().max(20_000).nullish(),
  category: z.string().trim().min(2).max(60),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  price: money,
  salePrice: money.nullish(),
  images: z.array(imageRef).max(10).default([]),
  /** The download for a digital product: an uploaded shop-product-file. */
  digitalMediaId: z.string().trim().regex(UUID, 'Upload the file again.').nullish(),
  /** The Stripe Tax category of a digital product (verified codes only). */
  taxCode: z.enum(DIGITAL_TAX_CODE_IDS).nullish(),
}

/** What a non-admin seller may send. Physical goods, shipping and placement are not theirs to set. */
export const sellerProductSchema = z.object(baseFields).strict()

/** What an admin may send for a MyVow listing. */
export const adminProductSchema = z
  .object({
    ...baseFields,
    // An admin may also mark MyVow's physical goods.
    taxCode: z.enum(ALL_TAX_CODE_IDS).nullish(),
    isPhysical: z.boolean().default(false),
    inventory: z.number().int().min(0).max(1_000_000).default(0),
    shippingCents: z.number().int().min(0).max(100_000).nullish(),
    featured: z.boolean().default(false),
    proceedsTo: z.enum(['general', 'building', 'programs']).nullish(),
    status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'ARCHIVED', 'OUT_OF_STOCK']).default('DRAFT'),
  })
  .strict()

function requireSeller(actor: ShopActor) {
  if (!canSellInShop(actor.role)) throw new HttpError(403, 'Your account cannot sell in the shop.')
}

async function uniqueProductSlug(name: string): Promise<string> {
  const base = slugify(name).slice(0, 60) || 'product'
  for (let i = 0; i < 5; i += 1) {
    const candidate = `${base}-${Math.random().toString(36).slice(2, 7)}`
    if (!(await prisma.product.findUnique({ where: { slug: candidate }, select: { id: true } }))) return candidate
  }
  throw new HttpError(409, 'Could not create a unique address for this product. Please try again.')
}

/**
 * A download may be attached only if it is a finished shop-product-file upload
 * made FOR this product -- so nobody can point a listing at someone else's file.
 */
async function assertOwnDownload(productId: string, mediaId: string): Promise<{ contentType: string }> {
  const media = await prisma.mediaObject.findUnique({
    where: { id: mediaId },
    select: { purpose: true, scopeId: true, status: true, contentType: true },
  })
  if (!media || media.purpose !== 'shop-product-file' || media.scopeId !== productId || media.status !== 'READY') {
    throw new HttpError(400, 'Upload the file for this product, then save again.')
  }
  return { contentType: media.contentType }
}

/**
 * Attaching a download also gives the product a tax category from the file's
 * type, unless one was already chosen -- so most sellers never have to pick.
 */
async function attachDownload(
  product: { id: string; taxCode: string | null },
  mediaId: string | null | undefined,
  chosenTaxCode: string | null | undefined,
  data: Prisma.ProductUpdateInput
) {
  if (mediaId === undefined) return
  if (mediaId) {
    const { contentType } = await assertOwnDownload(product.id, mediaId)
    if (!product.taxCode && chosenTaxCode === undefined) data.taxCode = taxCodeForFileType(contentType)
  }
  data.digitalMediaId = mediaId ?? null
}

/** Shared data from either schema, as Prisma columns. */
function columns(input: z.infer<typeof sellerProductSchema>) {
  return {
    name: input.name,
    description: input.description,
    longDescription: input.longDescription ?? null,
    category: input.category,
    // The legacy columns are strings: tags comma-joined, images a JSON array.
    tags: input.tags.join(','),
    images: JSON.stringify(input.images),
    price: input.price,
    salePrice: input.salePrice ?? null,
    taxCode: input.taxCode ?? null,
  }
}

export async function createShopProduct(actor: ShopActor, body: unknown) {
  requireSeller(actor)
  if (isShopAdmin(actor.role)) {
    const parsed = adminProductSchema.safeParse(body)
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Invalid product')
    const d = parsed.data
    // The file can only be uploaded once the product exists, so a new digital
    // product cannot start out on sale.
    if (!d.isPhysical && d.status === 'PUBLISHED') {
      throw new HttpError(409, 'Save a digital product as a draft, attach its file, then publish it.')
    }
    return prisma.product.create({
      data: {
        ...columns(d),
        slug: await uniqueProductSlug(d.name),
        sellerUserId: null,
        isPhysical: d.isPhysical,
        inventory: d.isPhysical ? d.inventory : 0,
        shippingCents: d.isPhysical ? (d.shippingCents ?? 0) : null,
        featured: d.featured,
        proceedsTo: d.proceedsTo ?? 'general',
        status: d.status,
      },
    })
  }
  const parsed = sellerProductSchema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const message =
      issue?.code === 'unrecognized_keys'
        ? 'Only MyVow can sell physical goods or set shipping, stock or placement.'
        : (issue?.message ?? 'Invalid product')
    throw new HttpError(400, message)
  }
  return prisma.product.create({
    data: {
      ...columns(parsed.data),
      slug: await uniqueProductSlug(parsed.data.name),
      sellerUserId: actor.userId,
      // Owner decision: only MyVow sells physical goods.
      isPhysical: false,
      inventory: 0,
      // A draft until the seller attaches the file and submits it for review:
      // the download can only be uploaded once the product exists.
      status: 'DRAFT',
    },
  })
}

/**
 * A seller sends a draft (or a listing sent back for changes) for admin
 * review. A digital product needs its download attached first: approving a
 * product nobody could deliver would sell nothing.
 */
export async function submitShopProduct(actor: ShopActor, slug: string) {
  requireSeller(actor)
  const product = await managedProduct(actor, slug)
  if (product.status !== 'DRAFT') throw new HttpError(409, 'Only a draft can be submitted for review.')
  if (!product.isPhysical && !product.digitalMediaId) {
    throw new HttpError(409, 'Attach the file buyers will download before submitting.')
  }
  return prisma.product.update({ where: { id: product.id }, data: { status: 'PENDING_APPROVAL' } })
}

/**
 * The product at `slug` as this actor may manage it, or a 404. An admin
 * manages every product; a seller only their own.
 */
async function managedProduct(actor: ShopActor, slug: string) {
  const product = await prisma.product.findUnique({ where: { slug } })
  if (!product) throw new HttpError(404, 'Product not found.')
  if (isShopAdmin(actor.role)) return product
  if (product.sellerUserId !== actor.userId) throw new HttpError(404, 'Product not found.')
  return product
}

export async function updateShopProduct(actor: ShopActor, slug: string, body: unknown) {
  requireSeller(actor)
  const product = await managedProduct(actor, slug)
  if (isShopAdmin(actor.role)) {
    const parsed = adminProductSchema.partial().safeParse(body)
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Invalid product')
    const d = parsed.data
    const data: Prisma.ProductUpdateInput = {}
    if (d.name !== undefined) data.name = d.name
    if (d.description !== undefined) data.description = d.description
    if (d.longDescription !== undefined) data.longDescription = d.longDescription ?? null
    if (d.category !== undefined) data.category = d.category
    if (d.tags !== undefined) data.tags = d.tags.join(',')
    if (d.images !== undefined) data.images = JSON.stringify(d.images)
    if (d.price !== undefined) data.price = d.price
    if (d.salePrice !== undefined) data.salePrice = d.salePrice ?? null
    if (d.taxCode !== undefined) data.taxCode = d.taxCode ?? null
    await attachDownload(product, d.digitalMediaId, d.taxCode, data)
    if (d.featured !== undefined) data.featured = d.featured
    if (d.proceedsTo !== undefined) data.proceedsTo = d.proceedsTo ?? null
    if (d.status !== undefined) data.status = d.status
    // Physical goods and shipping apply to MyVow's own listings only.
    if (product.sellerUserId === null) {
      if (d.isPhysical !== undefined) data.isPhysical = d.isPhysical
      if (d.inventory !== undefined) data.inventory = d.inventory
      if (d.shippingCents !== undefined) data.shippingCents = d.shippingCents ?? null
    } else if (d.isPhysical || d.shippingCents) {
      throw new HttpError(400, "A seller's product is digital; only MyVow's own listings can be physical.")
    }
    // Publishing a digital product without its file would sell nothing --
    // the same rule the approval queue enforces.
    const willBePhysical = d.isPhysical ?? product.isPhysical
    const willHaveFile = d.digitalMediaId !== undefined ? Boolean(d.digitalMediaId) : Boolean(product.digitalMediaId)
    if (d.status === 'PUBLISHED' && !willBePhysical && !willHaveFile) {
      throw new HttpError(409, 'Attach the download file before publishing a digital product.')
    }
    return prisma.product.update({ where: { id: product.id }, data })
  }

  const parsed = sellerProductSchema.partial().safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new HttpError(
      400,
      issue?.code === 'unrecognized_keys' ? 'You can change the listing details only.' : (issue?.message ?? 'Invalid product')
    )
  }
  const d = parsed.data
  const data: Prisma.ProductUpdateInput = {}
  if (d.name !== undefined) data.name = d.name
  if (d.description !== undefined) data.description = d.description
  if (d.longDescription !== undefined) data.longDescription = d.longDescription ?? null
  if (d.category !== undefined) data.category = d.category
  if (d.tags !== undefined) data.tags = d.tags.join(',')
  if (d.images !== undefined) data.images = JSON.stringify(d.images)
  if (d.price !== undefined) data.price = d.price
  if (d.salePrice !== undefined) data.salePrice = d.salePrice ?? null
  if (d.taxCode !== undefined) data.taxCode = d.taxCode ?? null
  await attachDownload(product, d.digitalMediaId, d.taxCode, data)
  // An edit to a live listing goes back to review: what buyers see is always
  // what an admin approved.
  if (product.status === 'PUBLISHED' && Object.keys(data).length > 0) data.status = 'PENDING_APPROVAL'
  return prisma.product.update({ where: { id: product.id }, data })
}

/** Removes a product from sale. Archived, never deleted: past orders point at it. */
export async function archiveShopProduct(actor: ShopActor, slug: string) {
  requireSeller(actor)
  const product = await managedProduct(actor, slug)
  await prisma.product.update({ where: { id: product.id }, data: { status: 'ARCHIVED' } })
}

/**
 * One product for a viewer. PUBLISHED products are public; anything else is
 * visible only to an admin or its own seller -- otherwise it does not exist.
 * Review authors' email addresses are never returned.
 */
export async function readShopProduct(slug: string, viewer: ShopActor | null) {
  const product = await prisma.product.findUnique({
    where: { slug },
    include: {
      reviews: {
        where: { verified: true },
        orderBy: { createdAt: 'desc' },
        select: { id: true, rating: true, title: true, body: true, authorName: true, verified: true, createdAt: true },
      },
    },
  })
  if (!product) return null
  if (product.status === 'PUBLISHED') return product
  if (viewer && (isShopAdmin(viewer.role) || product.sellerUserId === viewer.userId)) return product
  return null
}
