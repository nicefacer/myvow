/**
 * @jest-environment node
 */

/**
 * The coach's own testimonials page, against a real database.
 *
 * Two things to pin. A coach sees the unpublished testimonials as well as the
 * live ones, because a storefront recording lands unpublished for her to
 * review and a list of only the live ones would hide the ones waiting on her.
 * And publishing is scoped to the owner: another coach's testimonial answers
 * 404, the same as an id that does not exist, so an id is never an oracle.
 *
 * Run `npm run test:db:reset` first.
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
const route = require('@/app/api/coach/testimonials/[id]/route') as typeof import('@/app/api/coach/testimonials/[id]/route')
const { listCoachTestimonials, setCoachTestimonialPublished } =
  require('@/lib/testimonials/coach-testimonials') as typeof import('@/lib/testimonials/coach-testimonials')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

const actAs = (id: string | null, role = 'COACH') =>
  getServerSession.mockResolvedValue(id ? { user: { id, role, email: `${id}@x.test` } } : null)

async function makeCoach() {
  n += 1
  const user = await prisma.user.create({
    data: { email: `ct-${n}-${run}@example.test`, firstName: 'Co', lastName: `${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `ct-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a' },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}

async function makeTestimonial(profileId: string, isPublished: boolean) {
  n += 1
  return prisma.coachTestimonial.create({
    data: { profileId, body: `Body ${n}`, authorLabel: `Author ${n}`, isPublished },
    select: { id: true },
  })
}

function patch(body: unknown) {
  return new Request('http://coach.localhost/api/coach/testimonials/x', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
const params = (id: string) => ({ params: Promise.resolve({ id }) })

beforeAll(async () => {
  const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`
  if (current_database !== TEST_DB) throw new Error(`Refusing to run against ${current_database}`)
})

beforeEach(() => getServerSession.mockReset())

afterAll(async () => {
  await prisma.$disconnect()
})

describe('what the coach sees', () => {
  it('lists the unpublished ones too, newest first', async () => {
    const coach = await makeCoach()
    const older = await makeTestimonial(coach.profileId, true)
    const newer = await makeTestimonial(coach.profileId, false)

    const rows = await listCoachTestimonials(coach.profileId)
    expect(rows.map((r) => r.id)).toEqual([newer.id, older.id])
    // The one waiting on her is present and marked as such.
    expect(rows.find((r) => r.id === newer.id)!.isPublished).toBe(false)
  })

  it('never shows another coach testimonials', async () => {
    const mine = await makeCoach()
    const theirs = await makeCoach()
    await makeTestimonial(theirs.profileId, true)
    const own = await makeTestimonial(mine.profileId, true)

    expect((await listCoachTestimonials(mine.profileId)).map((r) => r.id)).toEqual([own.id])
  })

  it('reports whether there is a video without exposing the media id', async () => {
    const coach = await makeCoach()
    await makeTestimonial(coach.profileId, true)
    const rows = await listCoachTestimonials(coach.profileId)
    expect(rows[0].hasVideo).toBe(false)
    expect(rows[0]).not.toHaveProperty('videoMediaId')
  })
})

describe('publishing is the owner decision', () => {
  it('publishes and unpublishes her own', async () => {
    const coach = await makeCoach()
    const t = await makeTestimonial(coach.profileId, false)
    actAs(coach.userId)

    expect((await route.PATCH(patch({ isPublished: true }), params(t.id))).status).toBe(200)
    expect((await prisma.coachTestimonial.findUniqueOrThrow({ where: { id: t.id } })).isPublished).toBe(true)

    expect((await route.PATCH(patch({ isPublished: false }), params(t.id))).status).toBe(200)
    expect((await prisma.coachTestimonial.findUniqueOrThrow({ where: { id: t.id } })).isPublished).toBe(false)
  })

  it('refuses another coach testimonial with 404, not 403, and changes nothing', async () => {
    const mine = await makeCoach()
    const theirs = await makeCoach()
    const t = await makeTestimonial(theirs.profileId, false)
    actAs(mine.userId)

    // 403 would confirm the id belongs to somebody.
    expect((await route.PATCH(patch({ isPublished: true }), params(t.id))).status).toBe(404)
    expect((await prisma.coachTestimonial.findUniqueOrThrow({ where: { id: t.id } })).isPublished).toBe(false)
  })

  it('answers 404 for an id that does not exist, the same as one that is not hers', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    expect((await route.PATCH(patch({ isPublished: true }), params('no-such-testimonial'))).status).toBe(404)
  })

  it('rejects a body that is not a boolean, before touching anything', async () => {
    const coach = await makeCoach()
    const t = await makeTestimonial(coach.profileId, false)
    actAs(coach.userId)
    expect((await route.PATCH(patch({ isPublished: 'yes' }), params(t.id))).status).toBe(400)
    expect((await route.PATCH(patch({}), params(t.id))).status).toBe(400)
    expect((await prisma.coachTestimonial.findUniqueOrThrow({ where: { id: t.id } })).isPublished).toBe(false)
  })

  it('fails closed when signed out', async () => {
    const coach = await makeCoach()
    const t = await makeTestimonial(coach.profileId, false)
    actAs(null)
    expect((await route.PATCH(patch({ isPublished: true }), params(t.id))).status).toBe(401)
    expect((await prisma.coachTestimonial.findUniqueOrThrow({ where: { id: t.id } })).isPublished).toBe(false)
  })

  it('scopes the repository helper itself, not just the route', async () => {
    const mine = await makeCoach()
    const theirs = await makeCoach()
    const t = await makeTestimonial(theirs.profileId, false)
    expect(await setCoachTestimonialPublished(mine.profileId, t.id, true)).toBe(false)
    expect(await setCoachTestimonialPublished(theirs.profileId, t.id, true)).toBe(true)
  })
})
