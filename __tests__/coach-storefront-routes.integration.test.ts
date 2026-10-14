/**
 * @jest-environment node
 */

/**
 * Storefront routes end to end, session mocked. Proves the authz boundary and
 * the two invariants the public page depends on: sections replace atomically,
 * and BANNER/IDENTITY/CONTACT_CTA cannot be hidden.
 * Run `npm run test:db:reset` first.
 */
export {}
import crypto from 'crypto'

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
const route = require('@/app/api/coach/storefront/route') as typeof import('@/app/api/coach/storefront/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}
async function makeCoach() {
  n += 1
  const user = await prisma.user.create({
    data: { email: `sfrt-${n}-${run}@example.test`, firstName: 'C', lastName: `U${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `sfrt-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a' },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}
/** A finished storefront-image upload, as /api/media/uploads leaves it. */
async function uploadedImage(owner: { userId: string; profileId: string }, over: { purpose?: string; status?: 'READY' | 'PENDING' } = {}) {
  const media = await prisma.mediaObject.create({
    data: {
      ownerUserId: owner.userId,
      purpose: over.purpose ?? 'coach-profile-image',
      scopeId: owner.profileId,
      key: `coach-profile-images/${owner.profileId}/${crypto.randomUUID()}.jpg`,
      contentType: 'image/jpeg',
      sizeBytes: 100,
      originalName: 'me.jpg',
      status: over.status ?? 'READY',
    },
    select: { id: true },
  })
  return `/api/media/objects/${media.id}`
}
// On the CSP img-src list (src/lib/security/image-sources.ts).
const ALLOWED = 'https://images.unsplash.com/photo-1.jpg'
function patchReq(body: unknown): Request {
  return new Request('http://coach.localhost/api/coach/storefront', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('GET /api/coach/storefront', () => {
  it('returns the caller own profile and its sections', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.profile.handle).toContain('sfrt-')
    expect(body.sections).toEqual([])
  })

  it('403 for a user with no coach profile', async () => {
    const member = await prisma.user.create({
      data: { email: `sfmem-${run}@example.test`, firstName: 'M', lastName: 'M', role: 'MEMBER' },
      select: { id: true },
    })
    actAs(member.id)
    const res = await route.GET()
    expect(res.status).toBe(403)
  })
})

describe('PATCH /api/coach/storefront', () => {
  it('saves profile fields', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(patchReq({ profile: { title: 'LMFT', about: 'Fifteen years.' } }))
    expect(res.status).toBe(200)
    const row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { title: true, about: true },
    })
    expect(row).toEqual({ title: 'LMFT', about: 'Fifteen years.' })
  })

  it('saves the avatar, the cover image and the starting rate', async () => {
    // The editor is the only coachProfile writer in the application. Until it
    // collected these, the first real coach to publish got two broken images
    // and a permanent "Enquire" where her rate belongs.
    const coach = await makeCoach()
    actAs(coach.userId)
    const avatar = await uploadedImage(coach)
    const coverImage = await uploadedImage(coach)
    const res = await route.PATCH(patchReq({ profile: { avatar, coverImage, startingRate: '120.50' } }))
    expect(res.status).toBe(200)
    const row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { avatar: true, coverImage: true, startingRate: true },
    })
    expect(row?.avatar).toBe(avatar)
    expect(row?.coverImage).toBe(coverImage)
    // Exact cents. A float round trip is how 120.50 becomes 120.49999.
    expect(row?.startingRate?.toFixed(2)).toBe('120.50')
  })

  it('reads the starting rate back as a plain decimal string', async () => {
    // A Prisma Decimal cannot cross the server/client boundary, so
    // readStorefront hands the editor a string.
    const coach = await makeCoach()
    actAs(coach.userId)
    await route.PATCH(patchReq({ profile: { startingRate: '95' } }))
    const body = await (await route.GET()).json()
    expect(typeof body.profile.startingRate).toBe('string')
    expect(Number(body.profile.startingRate)).toBe(95)
  })

  it('clears the starting rate when the coach empties the field', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    await route.PATCH(patchReq({ profile: { startingRate: '120' } }))
    const res = await route.PATCH(patchReq({ profile: { startingRate: null } }))
    expect(res.status).toBe(200)
    const row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { startingRate: true },
    })
    expect(row?.startingRate).toBeNull()
  })

  it('REGRESSION: rejects an image address that is not absolute', async () => {
    // A bare "photo.jpg" was stored happily and then rendered as a relative
    // URL, which resolves against the storefront itself and shows a broken
    // image -- the outcome collecting these fields was meant to prevent.
    const coach = await makeCoach()
    actAs(coach.userId)
    for (const avatar of ['photo.jpg', 'www.example.com/a.jpg', '/local/a.jpg', 'ftp://x/a.jpg', '/api/media/objects/not-a-uuid']) {
      const res = await route.PATCH(patchReq({ profile: { avatar } }))
      expect(res.status).toBe(400)
    }
    const row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { avatar: true },
    })
    expect(row?.avatar).toBeNull()
  })

  it('REGRESSION: rejects an image the browser would block (CSP img-src)', async () => {
    // An address on any host outside img-src used to be saved and then blocked
    // by the browser, so every visitor saw a broken image.
    const coach = await makeCoach()
    actAs(coach.userId)
    for (const avatar of [
      'https://cdn.example.test/a.jpg',
      'http://images.unsplash.com/photo-1.jpg',
      'https://images.unsplash.com.evil.test/a.jpg',
      'https://user:pw@images.unsplash.com/a.jpg',
    ]) {
      const res = await route.PATCH(patchReq({ profile: { avatar } }))
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/upload/i)
    }
    const row = await prisma.coachProfile.findUnique({ where: { id: coach.profileId }, select: { avatar: true } })
    expect(row?.avatar).toBeNull()
  })

  it('REGRESSION: rejects an upload by another coach, a non-storefront upload and an unfinished one', async () => {
    const coach = await makeCoach()
    const other = await makeCoach()
    actAs(coach.userId)
    const theirs = await uploadedImage(other)
    const credential = await uploadedImage(coach, { purpose: 'coach-credential-file' })
    const unfinished = await uploadedImage(coach, { status: 'PENDING' })
    for (const avatar of [theirs, credential, unfinished, `/api/media/objects/${crypto.randomUUID()}`]) {
      expect((await route.PATCH(patchReq({ profile: { avatar } }))).status).toBe(400)
    }
    const row = await prisma.coachProfile.findUnique({ where: { id: coach.profileId }, select: { avatar: true } })
    expect(row?.avatar).toBeNull()
  })

  it('accepts an allowed-host address and clears it on an empty string', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const cover = await uploadedImage(coach)
    const ok = await route.PATCH(patchReq({ profile: { avatar: ALLOWED, coverImage: cover } }))
    expect(ok.status).toBe(200)
    const saved = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { avatar: true, coverImage: true },
    })
    expect(saved?.avatar).toBe(ALLOWED)
    expect(saved?.coverImage).toBe(cover)

    // Clearing the box must mean "no image", never src="".
    const cleared = await route.PATCH(patchReq({ profile: { avatar: '' } }))
    expect(cleared.status).toBe(200)
    const after = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { avatar: true, coverImage: true },
    })
    expect(after?.avatar).toBeNull()
    // Clearing one image must not disturb the other.
    expect(after?.coverImage).toBe(cover)
  })

  it('rejects a starting rate that is not a plain non-negative amount', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    for (const startingRate of ['120.555', '-5', 'free', '1e3', '999999999']) {
      const res = await route.PATCH(patchReq({ profile: { startingRate } }))
      expect(res.status).toBe(400)
    }
    const row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { startingRate: true },
    })
    expect(row?.startingRate).toBeNull()
  })

  it('REGRESSION: rejects a section heading longer than the read-time cap', async () => {
    // settings was z.record(z.unknown()): an authenticated coach could store
    // arbitrary unbounded JSON in ten rows. It is validated per kind at the
    // API boundary now, with the same caps sections.ts enforces on read.
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
          { kind: 'FAQ', isVisible: true, sortOrder: 2, settings: { heading: 'x'.repeat(121) } },
          { kind: 'CONTACT_CTA', isVisible: true, sortOrder: 3, settings: {} },
        ],
      })
    )
    expect(res.status).toBe(400)
  })

  it('REGRESSION: drops an unknown settings key rather than storing it', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
          {
            kind: 'FAQ',
            isVisible: true,
            sortOrder: 2,
            settings: { heading: 'Common questions', payload: { blob: 'x'.repeat(5000) } },
          },
          { kind: 'CONTACT_CTA', isVisible: true, sortOrder: 3, settings: {} },
        ],
      })
    )
    expect(res.status).toBe(200)
    const row = await prisma.coachStorefrontSection.findFirst({
      where: { profileId: coach.profileId, kind: 'FAQ' },
      select: { settings: true },
    })
    expect(row?.settings).toEqual({ heading: 'Common questions' })
  })

  it('REGRESSION: a sections patch replaces the whole ordered list atomically', async () => {
    // One PATCH of the list, not one request per move: a half-applied drag
    // must not leave two sections sharing a sortOrder.
    const coach = await makeCoach()
    actAs(coach.userId)
    await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
          { kind: 'ABOUT', isVisible: true, sortOrder: 2, settings: { heading: 'My story' } },
          { kind: 'CONTACT_CTA', isVisible: true, sortOrder: 3, settings: {} },
        ],
      })
    )
    await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
          { kind: 'CONTACT_CTA', isVisible: true, sortOrder: 2, settings: {} },
        ],
      })
    )
    const rows = await prisma.coachStorefrontSection.findMany({
      where: { profileId: coach.profileId },
      select: { kind: true, sortOrder: true },
      orderBy: { sortOrder: 'asc' },
    })
    expect(rows).toEqual([
      { kind: 'BANNER', sortOrder: 0 },
      { kind: 'IDENTITY', sortOrder: 1 },
      { kind: 'CONTACT_CTA', sortOrder: 2 },
    ])
    expect(new Set(rows.map((r) => r.sortOrder)).size).toBe(rows.length)
  })

  it.each(['BANNER', 'IDENTITY', 'CONTACT_CTA'] as const)(
    'REGRESSION: refuses to hide %s, with every always-visible kind present',
    async (hidden) => {
      // The full always-visible set is sent, so the refusal is for the HIDING and
      // not for an omission (which has its own tests below).
      const coach = await makeCoach()
      actAs(coach.userId)
      const res = await route.PATCH(
        patchReq({
          sections: (['BANNER', 'IDENTITY', 'CONTACT_CTA'] as const).map((kind, i) => ({
            kind,
            isVisible: kind !== hidden,
            sortOrder: i,
            settings: {},
          })),
        })
      )
      expect(res.status).toBe(400)
      expect(await prisma.coachStorefrontSection.count({ where: { profileId: coach.profileId } })).toBe(0)
    }
  )

  it('REGRESSION: rejects a duplicate kind rather than hitting the unique constraint', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({
        sections: [
          { kind: 'ABOUT', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'ABOUT', isVisible: true, sortOrder: 1, settings: {} },
        ],
      })
    )
    expect(res.status).toBe(400)
  })

  it('REGRESSION: refuses a sections patch that omits BANNER, and writes nothing', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
          { kind: 'ABOUT', isVisible: true, sortOrder: 2, settings: {} },
          { kind: 'CONTACT_CTA', isVisible: true, sortOrder: 3, settings: {} },
        ],
      })
    )
    const res = await route.PATCH(
      patchReq({
        profile: { title: 'SHOULD NOT SAVE' },
        sections: [
          { kind: 'IDENTITY', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'FAQ', isVisible: true, sortOrder: 1, settings: {} },
          { kind: 'CONTACT_CTA', isVisible: true, sortOrder: 2, settings: {} },
        ],
      })
    )
    expect(res.status).toBe(400)
    const rows = await prisma.coachStorefrontSection.findMany({
      where: { profileId: coach.profileId },
      select: { kind: true, sortOrder: true },
      orderBy: { sortOrder: 'asc' },
    })
    expect(rows).toEqual([
      { kind: 'BANNER', sortOrder: 0 },
      { kind: 'IDENTITY', sortOrder: 1 },
      { kind: 'ABOUT', sortOrder: 2 },
      { kind: 'CONTACT_CTA', sortOrder: 3 },
    ])
    const profile = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { title: true },
    })
    expect(profile?.title).toBe('T')
  })

  it('REGRESSION: refuses a sections patch that omits IDENTITY', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'CONTACT_CTA', isVisible: true, sortOrder: 1, settings: {} },
        ],
      })
    )
    expect(res.status).toBe(400)
  })

  it('REGRESSION: refuses a sections patch that omits CONTACT_CTA', async () => {
    // A patch replaces the whole list, so leaving it out would delete the only
    // enquiry path off the storefront.
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
          { kind: 'ABOUT', isVisible: true, sortOrder: 2, settings: {} },
        ],
      })
    )
    expect(res.status).toBe(400)
    expect(await prisma.coachStorefrontSection.count({ where: { profileId: coach.profileId } })).toBe(0)
  })

  it('403 on PATCH for a user with no coach profile', async () => {
    const member = await prisma.user.create({
      data: { email: `sfmem-patch-${run}@example.test`, firstName: 'M', lastName: 'P', role: 'MEMBER' },
      select: { id: true },
    })
    actAs(member.id)
    const res = await route.PATCH(patchReq({ publish: true }))
    expect(res.status).toBe(403)
  })

  it('rejects an unknown kind', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({ sections: [{ kind: 'LEGACY', isVisible: true, sortOrder: 0, settings: {} }] })
    )
    expect(res.status).toBe(400)
  })

  it('publishes and unpublishes', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    await route.PATCH(patchReq({ publish: true }))
    let row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { isPublished: true },
    })
    expect(row?.isPublished).toBe(true)

    await route.PATCH(patchReq({ publish: false }))
    row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { isPublished: true },
    })
    expect(row?.isPublished).toBe(false)
  })

  it('REGRESSION: never writes to another coach profile', async () => {
    const victim = await makeCoach()
    const attacker = await makeCoach()
    actAs(attacker.userId)
    await route.PATCH(patchReq({ profile: { title: 'HACKED' } }))
    const row = await prisma.coachProfile.findUnique({
      where: { id: victim.profileId },
      select: { title: true },
    })
    expect(row?.title).toBe('T')
  })
})
