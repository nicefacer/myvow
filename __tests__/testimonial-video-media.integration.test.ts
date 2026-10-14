/**
 * @jest-environment node
 */

/**
 * Slice 18a: the testimonial-video media purpose is readable by anyone other
 * than its owner only once a referencing Testimonial is APPROVED or a
 * referencing CoachTestimonial is published. Real Postgres (myvow_test).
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
const { canReadMedia } = require('@/lib/storage/media-service') as typeof import('@/lib/storage/media-service')
const { checkUpload } = require('@/lib/storage/media-policy') as typeof import('@/lib/storage/media-policy')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string) {
  const user = await prisma.user.create({
    data: { email: `tvid-${tag}-${run}@example.test`, firstName: 'Tvid', lastName: tag, role: 'MEMBER' },
    select: { id: true },
  })
  return user.id
}

async function makeVideo(ownerUserId: string, status: 'READY' | 'PENDING' = 'READY') {
  const id = crypto.randomUUID()
  const media = await prisma.mediaObject.create({
    data: {
      id,
      ownerUserId,
      purpose: 'testimonial-video',
      scopeId: ownerUserId,
      key: `testimonial-videos/${ownerUserId}/${id}.mp4`,
      contentType: 'video/mp4',
      sizeBytes: 2048,
      originalName: 'clip.mp4',
      status: status as never,
    },
  })
  return media
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('testimonial-video policy', () => {
  it('accepts mp4/webm/mov up to 200 MB and rejects other types / oversize', () => {
    expect(checkUpload({ purpose: 'testimonial-video', contentType: 'video/mp4', sizeBytes: 1000 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'testimonial-video', contentType: 'video/webm', sizeBytes: 1000 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'testimonial-video', contentType: 'video/quicktime', sizeBytes: 1000 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'testimonial-video', contentType: 'image/png', sizeBytes: 1000 }).ok).toBe(false)
    expect(checkUpload({ purpose: 'testimonial-video', contentType: 'video/mp4', sizeBytes: 201 * 1024 * 1024 }).ok).toBe(false)
  })
})

describe('canReadMedia for testimonial-video', () => {
  it('is owner-only until an approved Testimonial references it', async () => {
    const owner = await makeUser('owner')
    const other = await makeUser('other')
    const media = await makeVideo(owner)
    const otherViewer = { userId: other, role: 'MEMBER' as const }
    const ownerViewer = { userId: owner, role: 'MEMBER' as const }

    expect(await canReadMedia(null, media)).toBe(false)
    expect(await canReadMedia(otherViewer, media)).toBe(false)
    expect(await canReadMedia(ownerViewer, media)).toBe(true)

    const t = await prisma.testimonial.create({
      data: { userId: owner, authorDisplayName: 'Owner', body: 'Great', videoMediaId: media.id, status: 'PENDING' },
    })
    // PENDING referrer does not open it up.
    expect(await canReadMedia(otherViewer, media)).toBe(false)
    expect(await canReadMedia(null, media)).toBe(false)

    await prisma.testimonial.update({ where: { id: t.id }, data: { status: 'APPROVED', approvedAt: new Date() } })
    expect(await canReadMedia(otherViewer, media)).toBe(true)
    expect(await canReadMedia(null, media)).toBe(true)
  })

  it('opens up when a published CoachTestimonial references it, not an unpublished one', async () => {
    const owner = await makeUser('coach-owner')
    const other = await makeUser('coach-other')
    const media = await makeVideo(owner)
    const otherViewer = { userId: other, role: 'MEMBER' as const }

    const profile = await prisma.coachProfile.create({
      data: { userId: owner, handle: `tvid-${run}`, displayName: 'Coach', title: 'Coach', about: 'About' },
    })
    const ct = await prisma.coachTestimonial.create({
      data: { profileId: profile.id, body: 'Loved it', authorLabel: 'Anon', isPublished: false, videoMediaId: media.id },
    })
    expect(await canReadMedia(otherViewer, media)).toBe(false)

    await prisma.coachTestimonial.update({ where: { id: ct.id }, data: { isPublished: true } })
    expect(await canReadMedia(otherViewer, media)).toBe(true)
  })

  it('never opens a non-READY video even with an approved referrer', async () => {
    const owner = await makeUser('pending-owner')
    const other = await makeUser('pending-other')
    const media = await makeVideo(owner, 'PENDING')
    await prisma.testimonial.create({
      data: { userId: owner, authorDisplayName: 'Owner', body: 'Hi', videoMediaId: media.id, status: 'APPROVED', approvedAt: new Date() },
    })
    expect(await canReadMedia({ userId: other, role: 'MEMBER' }, media)).toBe(false)
    expect(await canReadMedia({ userId: owner, role: 'MEMBER' }, media)).toBe(false)
  })
})
