/**
 * @jest-environment node
 */

/**
 * The coach-products repository, reviews and public loaders against a real
 * Postgres. What only a real database shows: owner isolation (a coach cannot
 * touch another coach's product), the 1–3 package invariant and tier
 * uniqueness enforced at write time, publish gating, one-review-per-user with a
 * recomputed aggregate, and that the public loaders never return an
 * unpublished product.
 *
 * DATABASE_URL is repointed at myvow_test before anything importing @/lib/prisma
 * is required. Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const products = require('@/lib/coach-products/products') as typeof import('@/lib/coach-products/products')
const reviews = require('@/lib/coach-products/reviews') as typeof import('@/lib/coach-products/reviews')
const publicLoaders = require('@/lib/coach-products/public') as typeof import('@/lib/coach-products/public')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeCoach(tag: string, opts: { published?: boolean } = {}) {
  const user = await prisma.user.create({
    data: {
      email: `products-${tag}-${run}@example.test`,
      firstName: 'Coach',
      lastName: tag,
      role: 'COACH',
    },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `coach-${tag}-${run}`,
      displayName: `Coach ${tag}`,
      title: 'Marriage & Family Therapist',
      about: 'Helping couples.',
      isPublished: opts.published ?? false,
    },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}

async function makeMember(tag: string) {
  const user = await prisma.user.create({
    data: {
      email: `member-${tag}-${run}@example.test`,
      firstName: 'Member',
      lastName: tag,
      role: 'MEMBER',
    },
    select: { id: true },
  })
  return user.id
}

describe('createProduct', () => {
  it('creates a draft with a slug derived from the title', async () => {
    const coach = await makeCoach('create')
    const product = await products.createProduct(coach.profileId, {
      productType: 'ONE_ON_ONE',
      title: 'Marriage Restoration Coaching',
    })
    expect(product.visibility).toBe('DRAFT')
    expect(product.slug).toBe('marriage-restoration-coaching')
  })

  it('gives colliding titles distinct slugs', async () => {
    const coach = await makeCoach('slug')
    const a = await products.createProduct(coach.profileId, { productType: 'GROUP', title: 'Grief Group' })
    const b = await products.createProduct(coach.profileId, { productType: 'GROUP', title: 'Grief Group' })
    expect(a.slug).toBe('grief-group')
    expect(b.slug).toBe('grief-group-2')
  })
})

describe('owner isolation', () => {
  it('coach B cannot read, update or delete coach A\'s product', async () => {
    const a = await makeCoach('ownerA')
    const b = await makeCoach('ownerB')
    const product = await products.createProduct(a.profileId, {
      productType: 'CUSTOM',
      title: 'A private thing',
    })

    expect(await products.getOwnedProduct(b.profileId, product.id)).toBeNull()
    expect(await products.updateProduct(b.profileId, product.id, { tagline: 'hijacked' })).toBeNull()
    expect(await products.deleteProduct(b.profileId, product.id)).toBe(false)

    // A still owns it, untouched.
    const stillThere = await products.getOwnedProduct(a.profileId, product.id)
    expect(stillThere?.tagline ?? null).toBeNull()
  })
})

describe('replacePackages', () => {
  it('rejects empty, oversized and duplicate-tier sets', async () => {
    const coach = await makeCoach('pkg')
    const product = await products.createProduct(coach.profileId, { productType: 'PACKAGE', title: 'Pkg' })

    await expect(products.replacePackages(coach.profileId, product.id, [])).rejects.toThrow(
      products.ProductValidationError
    )
    await expect(
      products.replacePackages(coach.profileId, product.id, [
        { tier: 'BASIC', name: 'b', priceCents: 1000 },
        { tier: 'STANDARD', name: 's', priceCents: 2000 },
        { tier: 'PREMIUM', name: 'p', priceCents: 3000 },
        { tier: 'BASIC', name: 'b2', priceCents: 4000 },
      ])
    ).rejects.toThrow(products.ProductValidationError)
    await expect(
      products.replacePackages(coach.profileId, product.id, [
        { tier: 'BASIC', name: 'b', priceCents: 1000 },
        { tier: 'BASIC', name: 'b2', priceCents: 2000 },
      ])
    ).rejects.toThrow(/different tier/)
    await expect(
      products.replacePackages(coach.profileId, product.id, [
        { tier: 'BASIC', name: 'b', priceCents: -1 },
      ])
    ).rejects.toThrow(/non-negative/)
  })

  it('replaces the set and preserves tier order', async () => {
    const coach = await makeCoach('pkgok')
    const product = await products.createProduct(coach.profileId, { productType: 'PACKAGE', title: 'Pkg ok' })
    await products.replacePackages(coach.profileId, product.id, [
      { tier: 'PREMIUM', name: 'Premium', priceCents: 15000 },
      { tier: 'BASIC', name: 'Basic', priceCents: 5000 },
    ])
    const owned = await products.getOwnedProduct(coach.profileId, product.id)
    expect(owned?.packages.map((p) => p.tier)).toEqual(['PREMIUM', 'BASIC']) // sortOrder = input order
    expect(owned?.packages).toHaveLength(2)
  })
})

describe('publishProduct', () => {
  it('refuses to publish without a description or package', async () => {
    const coach = await makeCoach('pub')
    const product = await products.createProduct(coach.profileId, { productType: 'WEBINAR', title: 'Webinar' })

    await expect(products.publishProduct(coach.profileId, product.id)).rejects.toThrow(/description/)

    await products.updateProduct(coach.profileId, product.id, { description: 'A real description.' })
    await expect(products.publishProduct(coach.profileId, product.id)).rejects.toThrow(/package/)

    await products.replacePackages(coach.profileId, product.id, [
      { tier: 'BASIC', name: 'Basic', priceCents: 5000 },
    ])
    const published = await products.publishProduct(coach.profileId, product.id)
    expect(published?.visibility).toBe('PUBLISHED')
  })

  it('returns null for a non-owner', async () => {
    const a = await makeCoach('pubA')
    const b = await makeCoach('pubB')
    const product = await products.createProduct(a.profileId, { productType: 'CUSTOM', title: 'x' })
    expect(await products.publishProduct(b.profileId, product.id)).toBeNull()
  })
})

describe('reviews', () => {
  async function publishedProductFor(coachTag: string) {
    const coach = await makeCoach(coachTag, { published: true })
    const product = await products.createProduct(coach.profileId, {
      productType: 'ONE_ON_ONE',
      title: `Reviewable ${coachTag}`,
    })
    await products.updateProduct(coach.profileId, product.id, { description: 'desc' })
    await products.replacePackages(coach.profileId, product.id, [
      { tier: 'BASIC', name: 'Basic', priceCents: 5000 },
    ])
    await products.publishProduct(coach.profileId, product.id)
    return { coach, productId: product.id }
  }

  const dims = { overall: 5, communication: 5, knowledge: 5, helpfulness: 5, wouldRecommend: true }

  it('records one review per user and recomputes the aggregate', async () => {
    const { productId } = await publishedProductFor('rev1')
    const m1 = await makeMember('rev1a')
    const m2 = await makeMember('rev1b')

    await reviews.submitReview(productId, m1, { ...dims, overall: 4, comment: 'Good.' })
    await reviews.submitReview(productId, m2, { ...dims, overall: 2, comment: 'Okay.' })

    const p = await prisma.coachProduct.findUnique({
      where: { id: productId },
      select: { ratingAverage: true, ratingCount: true },
    })
    expect(p?.ratingCount).toBe(2)
    expect(p?.ratingAverage).toBeCloseTo(3, 5)
  })

  it('a second review by the same user updates, not duplicates', async () => {
    const { productId } = await publishedProductFor('rev2')
    const m = await makeMember('rev2a')
    await reviews.submitReview(productId, m, { ...dims, overall: 5, comment: 'First.' })
    await reviews.submitReview(productId, m, { ...dims, overall: 1, comment: 'Changed my mind.' })

    const p = await prisma.coachProduct.findUnique({
      where: { id: productId },
      select: { ratingAverage: true, ratingCount: true },
    })
    expect(p?.ratingCount).toBe(1)
    expect(p?.ratingAverage).toBeCloseTo(1, 5)
  })

  it('rejects an out-of-range dimension', async () => {
    const { productId } = await publishedProductFor('rev3')
    const m = await makeMember('rev3a')
    await expect(
      reviews.submitReview(productId, m, { ...dims, overall: 6, comment: 'nope' })
    ).rejects.toThrow(reviews.ReviewValidationError)
  })
})

describe('public loaders', () => {
  it('return only published products, excluding drafts and private', async () => {
    const coach = await makeCoach('pubload', { published: true })

    const draft = await products.createProduct(coach.profileId, { productType: 'CUSTOM', title: 'Draft one' })
    const priv = await products.createProduct(coach.profileId, { productType: 'CUSTOM', title: 'Private one' })
    const live = await products.createProduct(coach.profileId, { productType: 'CUSTOM', title: 'Live one' })

    await products.updateProduct(coach.profileId, priv.id, { description: 'd' })
    await products.setVisibility(coach.profileId, priv.id, 'PRIVATE')

    await products.updateProduct(coach.profileId, live.id, { description: 'd' })
    await products.replacePackages(coach.profileId, live.id, [
      { tier: 'BASIC', name: 'Basic', priceCents: 5000 },
    ])
    await products.publishProduct(coach.profileId, live.id)

    const list = await publicLoaders.getPublishedProductsForProfileId(coach.profileId)
    const ids = list.map((p) => p.id)
    expect(ids).toContain(live.id)
    expect(ids).not.toContain(draft.id)
    expect(ids).not.toContain(priv.id)
  })

  it('load a published product by handle + slug, and null for unknown/unpublished', async () => {
    const coach = await makeCoach('byslug', { published: true })
    const handle = `coach-byslug-${run}`
    const product = await products.createProduct(coach.profileId, {
      productType: 'ONE_ON_ONE',
      title: 'Findable Product',
    })
    await products.updateProduct(coach.profileId, product.id, { description: 'd' })
    await products.replacePackages(coach.profileId, product.id, [
      { tier: 'BASIC', name: 'Basic', priceCents: 5000 },
    ])

    // Still a draft: not findable.
    expect(await publicLoaders.getPublishedProductByHandleSlug(handle, 'findable-product')).toBeNull()

    await products.publishProduct(coach.profileId, product.id)
    const found = await publicLoaders.getPublishedProductByHandleSlug(handle, 'findable-product')
    expect(found?.product.id).toBe(product.id)
    expect(found?.profile.handle).toBe(handle)

    expect(await publicLoaders.getPublishedProductByHandleSlug(handle, 'no-such-slug')).toBeNull()
  })
})

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})
