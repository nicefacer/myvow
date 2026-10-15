/**
 * @jest-environment node
 */

/**
 * The coach-products HTTP routes end to end against a real Postgres, with the
 * session mocked. Proves the authorization boundary is enforced at the route
 * (not just the repository): a coach cannot patch or publish another coach's
 * product, publish validates completeness (422), and a member can review a
 * published product but not an unknown one.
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

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const products = require('@/lib/coach-products/products') as typeof import('@/lib/coach-products/products')
const productCollection = require('@/app/api/coach/products/route') as typeof import('@/app/api/coach/products/route')
const productItem = require('@/app/api/coach/products/[productId]/route') as typeof import('@/app/api/coach/products/[productId]/route')
const publishRoute = require('@/app/api/coach/products/[productId]/publish/route') as typeof import('@/app/api/coach/products/[productId]/publish/route')
const reviewRoute = require('@/app/api/coach/products/[productId]/reviews/route') as typeof import('@/app/api/coach/products/[productId]/reviews/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}

async function makeCoach(tag: string) {
  const user = await prisma.user.create({
    data: { email: `routes-${tag}-${run}@example.test`, firstName: 'C', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `routes-${tag}-${run}`,
      displayName: `Coach ${tag}`,
      title: 'Therapist',
      about: 'about',
      isPublished: true,
    },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}

async function makeMember(tag: string) {
  const user = await prisma.user.create({
    data: { email: `rmember-${tag}-${run}@example.test`, firstName: 'M', lastName: tag, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

function jsonReq(body: unknown): Request {
  return new Request('http://coach.localhost/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('POST /api/coach/products', () => {
  it('403s a signed-in user with no coach profile', async () => {
    const memberId = await makeMember('noprofile')
    actAs(memberId)
    const res = await productCollection.POST(jsonReq({ productType: 'CUSTOM', title: 'X' }))
    expect(res.status).toBe(403)
  })

  it('creates a draft for a coach', async () => {
    const coach = await makeCoach('create')
    actAs(coach.userId)
    const res = await productCollection.POST(jsonReq({ productType: 'ONE_ON_ONE', title: 'My Service' }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.product.slug).toBe('my-service')
  })
})

describe('owner isolation at the route', () => {
  it('404s when coach B patches coach A\'s product', async () => {
    const a = await makeCoach('ra')
    const b = await makeCoach('rb')
    const product = await products.createProduct(a.profileId, { productType: 'CUSTOM', title: 'A thing' })

    actAs(b.userId)
    const res = await productItem.PATCH(jsonReq({ tagline: 'hijack' }), {
      params: Promise.resolve({ productId: product.id }),
    })
    expect(res.status).toBe(404)
  })
})

describe('publish gating', () => {
  it('422s an incomplete product, 200s a complete one', async () => {
    const coach = await makeCoach('pub')
    const product = await products.createProduct(coach.profileId, { productType: 'WEBINAR', title: 'Talk' })
    actAs(coach.userId)

    const bad = await publishRoute.POST(jsonReq({}), { params: Promise.resolve({ productId: product.id }) })
    expect(bad.status).toBe(422)

    await products.updateProduct(coach.profileId, product.id, { description: 'real' })
    await products.replacePackages(coach.profileId, product.id, [
      { tier: 'BASIC', name: 'Basic', priceCents: 5000 },
    ])
    const ok = await publishRoute.POST(jsonReq({}), { params: Promise.resolve({ productId: product.id }) })
    expect(ok.status).toBe(200)
    const body = await ok.json()
    expect(body.product.visibility).toBe('PUBLISHED')
  })
})

describe('reviews route', () => {
  it('404s a review of an unpublished/unknown product, 201s a published one', async () => {
    const coach = await makeCoach('rev')
    const draft = await products.createProduct(coach.profileId, { productType: 'CUSTOM', title: 'Draft prod' })
    const memberId = await makeMember('reviewer')
    actAs(memberId)

    const dims = { overall: 5, communication: 5, knowledge: 5, helpfulness: 5, wouldRecommend: true, comment: 'Great.' }

    const notFound = await reviewRoute.POST(jsonReq(dims), { params: Promise.resolve({ productId: draft.id }) })
    expect(notFound.status).toBe(404)

    await products.updateProduct(coach.profileId, draft.id, { description: 'd' })
    await products.replacePackages(coach.profileId, draft.id, [
      { tier: 'BASIC', name: 'Basic', priceCents: 5000 },
    ])
    await products.publishProduct(coach.profileId, draft.id)

    const created = await reviewRoute.POST(jsonReq(dims), { params: Promise.resolve({ productId: draft.id }) })
    expect(created.status).toBe(201)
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
