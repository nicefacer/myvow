/**
 * @jest-environment node
 */

/**
 * Slice 18a task 3: POST /api/testimonials accepts a testimonial video the
 * caller owns, silently strips links from title/body, and createCoachTestimonial
 * strips links too. Real Postgres (myvow_test).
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

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/ai/agents', () => ({
  moderateTestimonial: jest.fn(async () => ({ flagged: false, reason: null })),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { POST, GET } = require('@/app/api/testimonials/route') as typeof import('@/app/api/testimonials/route')
const { createCoachTestimonial } = require('@/lib/testimonials/coach-testimonials') as typeof import('@/lib/testimonials/coach-testimonials')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const BODY = 'This season of coaching changed how we talk to each other.'

async function makeUser(tag: string) {
  return prisma.user.create({
    data: { email: `tsub-${tag}-${run}@example.test`, firstName: 'Tsub', lastName: tag, role: 'MEMBER', displayName: `Pen ${tag}` },
    select: { id: true, email: true },
  })
}

async function makeMedia(
  ownerUserId: string,
  opts: { purpose?: string; status?: 'READY' | 'PENDING' } = {},
) {
  const id = crypto.randomUUID()
  return prisma.mediaObject.create({
    data: {
      id,
      ownerUserId,
      purpose: opts.purpose ?? 'testimonial-video',
      scopeId: ownerUserId,
      key: `testimonial-videos/${ownerUserId}/${id}.mp4`,
      contentType: 'video/mp4',
      sizeBytes: 2048,
      originalName: 'clip.mp4',
      status: (opts.status ?? 'READY') as never,
    },
  })
}

function post(payload: unknown) {
  return POST(
    new Request('http://localhost/api/testimonials', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }) as never,
  )
}

beforeEach(() => { currentSession = null })
afterAll(async () => { await prisma.$disconnect() })

describe('POST /api/testimonials (video + link stripping)', () => {
  it('persists a videoMediaId the caller owns (READY testimonial-video)', async () => {
    const u = await makeUser('own')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(u.id)
    const res = await post({ body: BODY, videoMediaId: media.id })
    expect(res.status).toBe(201)
    const { testimonial } = await res.json()
    const row = await prisma.testimonial.findUniqueOrThrow({ where: { id: testimonial.id } })
    expect(row.videoMediaId).toBe(media.id)
    expect(row.status).toBe('PENDING')
  })

  it('400 for a video owned by another user', async () => {
    const u = await makeUser('a')
    const other = await makeUser('b')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(other.id)
    const res = await post({ body: BODY, videoMediaId: media.id })
    expect(res.status).toBe(400)
    expect(await prisma.testimonial.count({ where: { userId: u.id } })).toBe(0)
  })

  it('400 for the wrong media purpose', async () => {
    const u = await makeUser('purp')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(u.id, { purpose: 'coach-avatar' })
    const res = await post({ body: BODY, videoMediaId: media.id })
    expect(res.status).toBe(400)
  })

  it('400 for a PENDING (unfinished) video', async () => {
    const u = await makeUser('pend')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(u.id, { status: 'PENDING' })
    const res = await post({ body: BODY, videoMediaId: media.id })
    expect(res.status).toBe(400)
  })

  it('400 for an unknown videoMediaId', async () => {
    const u = await makeUser('unk')
    currentSession = { user: { email: u.email } }
    const res = await post({ body: BODY, videoMediaId: crypto.randomUUID() })
    expect(res.status).toBe(400)
  })

  it('silently strips links from title and body', async () => {
    const u = await makeUser('links')
    currentSession = { user: { email: u.email } }
    const res = await post({
      title: 'Loved it www.spam.io/deal',
      body: 'We grew so much, see https://spam.example.com/offer for more info today.',
    })
    expect(res.status).toBe(201)
    const { testimonial } = await res.json()
    const row = await prisma.testimonial.findUniqueOrThrow({ where: { id: testimonial.id } })
    expect(row.title).not.toMatch(/http|www/i)
    expect(row.body).not.toMatch(/http|www/i)
    expect(row.body).toContain('We grew so much')
    expect(row.title).toContain('Loved it')
  })

  it('stores a null title when the title is only a link', async () => {
    const u = await makeUser('tnull')
    currentSession = { user: { email: u.email } }
    const res = await post({ title: 'https://spam.example.com', body: BODY })
    expect(res.status).toBe(201)
    const { testimonial } = await res.json()
    const row = await prisma.testimonial.findUniqueOrThrow({ where: { id: testimonial.id } })
    expect(row.title).toBeNull()
  })

  it('400 "Add a few words or a video." when the body is only a link and no video', async () => {
    const u = await makeUser('linkonly')
    currentSession = { user: { email: u.email } }
    const res = await post({ body: 'https://spam.example.com/a-really-long-path' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Add a few words or a video.')
  })

  it('201 with a link-only body when a valid video is attached (empty body allowed)', async () => {
    const u = await makeUser('linkvid')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(u.id)
    const res = await post({ body: 'https://spam.example.com/a-really-long-path', videoMediaId: media.id })
    expect(res.status).toBe(201)
    const { testimonial } = await res.json()
    const row = await prisma.testimonial.findUniqueOrThrow({ where: { id: testimonial.id } })
    expect(row.body).toBe('')
    expect(row.videoMediaId).toBe(media.id)
  })
})

describe('video-only submissions', () => {
  it('201 with a video and NO body field (stored body is empty)', async () => {
    const u = await makeUser('vonly1')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(u.id)
    const res = await post({ videoMediaId: media.id })
    expect(res.status).toBe(201)
    const { testimonial } = await res.json()
    const row = await prisma.testimonial.findUniqueOrThrow({ where: { id: testimonial.id } })
    expect(row.body).toBe('')
    expect(row.videoMediaId).toBe(media.id)
  })

  it('201 with a video and an empty-string body', async () => {
    const u = await makeUser('vonly2')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(u.id)
    const res = await post({ body: '', videoMediaId: media.id })
    expect(res.status).toBe(201)
    const { testimonial } = await res.json()
    const row = await prisma.testimonial.findUniqueOrThrow({ where: { id: testimonial.id } })
    expect(row.body).toBe('')
  })

  it('400 for a short body (under 20 chars) with no video', async () => {
    const u = await makeUser('short')
    currentSession = { user: { email: u.email } }
    const res = await post({ body: 'short' })
    expect(res.status).toBe(400)
    expect(await prisma.testimonial.count({ where: { userId: u.id } })).toBe(0)
  })

  it('400 for no body and no video', async () => {
    const u = await makeUser('nothing')
    currentSession = { user: { email: u.email } }
    const res = await post({})
    expect(res.status).toBe(400)
  })

  it('still 400 for a video-only submission with someone elses video', async () => {
    const u = await makeUser('vfor')
    const other = await makeUser('vfor-o')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(other.id)
    const res = await post({ videoMediaId: media.id })
    expect(res.status).toBe(400)
  })
})

describe('GET /api/testimonials exposes videoMediaId', () => {
  it('?mine=1 includes videoMediaId', async () => {
    const u = await makeUser('mine')
    currentSession = { user: { email: u.email } }
    const media = await makeMedia(u.id)
    await post({ body: BODY, videoMediaId: media.id })
    const res = await GET(new Request('http://localhost/api/testimonials?mine=1') as never)
    const { testimonials } = await res.json()
    expect(testimonials[0].videoMediaId).toBe(media.id)
  })

  it('public wall includes videoMediaId on approved rows', async () => {
    const u = await makeUser('wall')
    const media = await makeMedia(u.id)
    const t = await prisma.testimonial.create({
      data: {
        userId: u.id, authorDisplayName: 'Wall', body: BODY, videoMediaId: media.id,
        status: 'APPROVED', approvedAt: new Date(Date.now() + 60_000),
      },
    })
    const res = await GET(new Request('http://localhost/api/testimonials?limit=50') as never)
    const { testimonials } = await res.json()
    const found = testimonials.find((x: any) => x.id === t.id)
    expect(found).toBeDefined()
    expect(found.videoMediaId).toBe(media.id)
  })
})

describe('createCoachTestimonial', () => {
  it('strips links from the body and persists', async () => {
    const u = await makeUser('coach')
    const profile = await prisma.coachProfile.create({
      data: { userId: u.id, handle: `tsub-${run}`, displayName: 'Coach', title: 'Coach', about: 'About' },
    })
    const row = await createCoachTestimonial({
      profileId: profile.id,
      body: 'Wonderful guidance, visit https://spam.example.com/x and www.spam.io now.',
      authorLabel: 'David & Emma',
    })
    const stored = await prisma.coachTestimonial.findUniqueOrThrow({ where: { id: row.id } })
    expect(stored.body).not.toMatch(/http|www/i)
    expect(stored.body).toContain('Wonderful guidance')
    expect(stored.authorLabel).toBe('David & Emma')
    expect(stored.isPublished).toBe(true)
    expect(stored.videoMediaId).toBeNull()
  })

  it('persists videoMediaId and isPublished', async () => {
    const u = await makeUser('coach2')
    const profile = await prisma.coachProfile.create({
      data: { userId: u.id, handle: `tsub2-${run}`, displayName: 'Coach', title: 'Coach', about: 'About' },
    })
    const media = await makeMedia(u.id)
    const row = await createCoachTestimonial({
      profileId: profile.id, body: 'Great', authorLabel: 'Anonymous', videoMediaId: media.id, isPublished: false,
    })
    const stored = await prisma.coachTestimonial.findUniqueOrThrow({ where: { id: row.id } })
    expect(stored.videoMediaId).toBe(media.id)
    expect(stored.isPublished).toBe(false)
  })
  describe('video validation', () => {
    async function coachWithProfile(tag: string) {
      const u = await makeUser(tag)
      const profile = await prisma.coachProfile.create({
        data: { userId: u.id, handle: `tsub-${tag}-${run}`, displayName: 'Coach', title: 'Coach', about: 'About' },
      })
      return { u, profile }
    }

    it('rejects a video owned by a different user', async () => {
      const { profile } = await coachWithProfile('vother')
      const other = await makeUser('vother-owner')
      const media = await makeMedia(other.id)
      await expect(
        createCoachTestimonial({ profileId: profile.id, body: 'Great', authorLabel: 'A', videoMediaId: media.id }),
      ).rejects.toThrow('Invalid video.')
      expect(await prisma.coachTestimonial.count({ where: { profileId: profile.id } })).toBe(0)
    })

    it('rejects a media object with a non-testimonial-video purpose', async () => {
      const { u, profile } = await coachWithProfile('vpurpose')
      const media = await makeMedia(u.id, { purpose: 'avatar' })
      await expect(
        createCoachTestimonial({ profileId: profile.id, body: 'Great', authorLabel: 'A', videoMediaId: media.id }),
      ).rejects.toThrow('Invalid video.')
    })

    it('rejects a PENDING video', async () => {
      const { u, profile } = await coachWithProfile('vpending')
      const media = await makeMedia(u.id, { status: 'PENDING' })
      await expect(
        createCoachTestimonial({ profileId: profile.id, body: 'Great', authorLabel: 'A', videoMediaId: media.id }),
      ).rejects.toThrow('Invalid video.')
    })

    it('rejects a nonexistent video id and an unknown profile', async () => {
      const { profile } = await coachWithProfile('vmissing')
      await expect(
        createCoachTestimonial({ profileId: profile.id, body: 'Great', authorLabel: 'A', videoMediaId: crypto.randomUUID() }),
      ).rejects.toThrow('Invalid video.')
      const u = await makeUser('vnoprofile')
      const media = await makeMedia(u.id)
      await expect(
        createCoachTestimonial({ profileId: 'no-such-profile', body: 'Great', authorLabel: 'A', videoMediaId: media.id }),
      ).rejects.toThrow('Coach profile not found.')
    })
  })
})
