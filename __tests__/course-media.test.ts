/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    coachCourse: { findUnique: jest.fn() },
    coachCourseEnrollment: { count: jest.fn().mockResolvedValue(0) },
    coachCourseRelease: { findUnique: jest.fn() },
    mediaObject: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), findMany: jest.fn(), delete: jest.fn(), deleteMany: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { checkUpload, mediaKey, maxBytesFor, safeOriginalName, isMediaPurpose } from '@/lib/storage/media-policy'
import { objectStoreOrigin } from '@/lib/storage/object-store-origin'
import { objectStoreConfigFromEnv, ObjectStoreNotConfiguredError, createObjectStore } from '@/lib/storage/object-store'
import { createUpload, completeUpload, canReadMedia, signedReadUrl, purgeStalePendingUploads, purgeCourseMedia, MediaError } from '@/lib/storage/media-service'
import type { ObjectStore } from '@/lib/storage/object-store'

const p = prisma as any
const COURSE = '11111111-1111-4111-8111-111111111111'
const MEDIA = '66666666-6666-4666-8666-666666666666'
const coach = { userId: 'coach-1', role: 'COACH' as const }
const stranger = { userId: 'x', role: 'MEMBER' as const }

function fakeStore(over: Partial<ObjectStore> = {}): ObjectStore & { [k: string]: jest.Mock } {
  return {
    presignPut: jest.fn().mockResolvedValue('https://store/put?sig'),
    presignGet: jest.fn().mockResolvedValue('https://store/get?sig'),
    head: jest.fn(),
    getBytes: jest.fn(),
    putBytes: jest.fn(),
    delete: jest.fn().mockResolvedValue(undefined),
    ...over,
  } as never
}

beforeEach(() => jest.clearAllMocks())

describe('media policy', () => {
  it('accepts only the listed types, and derives the extension from the type', () => {
    expect(checkUpload({ purpose: 'course-image', contentType: 'image/png', sizeBytes: 10 })).toMatchObject({ ok: true, extension: 'png' })
    expect(checkUpload({ purpose: 'course-image', contentType: 'IMAGE/JPEG; charset=x', sizeBytes: 10 })).toMatchObject({ ok: true, extension: 'jpg' })
    expect(checkUpload({ purpose: 'course-image', contentType: 'image/svg+xml', sizeBytes: 10 }).ok).toBe(false)
    expect(checkUpload({ purpose: 'course-video', contentType: 'application/x-msdownload', sizeBytes: 10 }).ok).toBe(false)
    expect(checkUpload({ purpose: 'course-file', contentType: 'text/html', sizeBytes: 10 }).ok).toBe(false)
  })

  it('enforces size ceilings, tunable by env', () => {
    expect(checkUpload({ purpose: 'course-image', contentType: 'image/png', sizeBytes: 0 }).ok).toBe(false)
    expect(checkUpload({ purpose: 'course-image', contentType: 'image/png', sizeBytes: 11 * 1024 * 1024 }).ok).toBe(false)
    const env = { MEDIA_MAX_COURSE_IMAGE_BYTES: '20000000' } as unknown as NodeJS.ProcessEnv
    expect(checkUpload({ purpose: 'course-image', contentType: 'image/png', sizeBytes: 11 * 1024 * 1024, env }).ok).toBe(true)
    expect(maxBytesFor('course-video', { MEDIA_MAX_COURSE_VIDEO_BYTES: '99999999999' } as unknown as NodeJS.ProcessEnv)).toBe(2_147_483_647)
  })

  it('builds keys from UUIDs and a fixed extension only', () => {
    expect(mediaKey({ purpose: 'course-video', scopeId: COURSE, objectId: MEDIA, extension: 'mp4' })).toBe(`videos/${COURSE}/${MEDIA}.mp4`)
    expect(() => mediaKey({ purpose: 'course-video', scopeId: '../x', objectId: MEDIA, extension: 'mp4' })).toThrow()
    expect(() => mediaKey({ purpose: 'course-video', scopeId: COURSE, objectId: MEDIA, extension: 'exe' })).toThrow()
  })

  it('cleans display names', () => {
    expect(safeOriginalName('C:\\Users\\me\\..\\photo.png')).toBe('photo.png')
    expect(safeOriginalName('')).toBe('file')
    expect(isMediaPurpose('course-image')).toBe(true)
    expect(isMediaPurpose('toString')).toBe(false)
  })
})

describe('object store configuration', () => {
  it('names every missing variable and never builds with an http endpoint', () => {
    expect(() => objectStoreConfigFromEnv({} as NodeJS.ProcessEnv)).toThrow(ObjectStoreNotConfiguredError)
    try {
      objectStoreConfigFromEnv({ OBJECT_STORE_BUCKET: 'b-1', OBJECT_STORE_REGION: 'us-east-1', OBJECT_STORE_ACCESS_KEY_ID: 'k', OBJECT_STORE_SECRET_ACCESS_KEY: 's', OBJECT_STORE_ENDPOINT: 'http://x' } as unknown as NodeJS.ProcessEnv)
    } catch (err) {
      expect((err as Error).message).toMatch(/OBJECT_STORE_ENDPOINT/)
      expect((err as Error).message).not.toMatch(/ s\b/)
    }
  })

  it('derives the CSP origin from the same settings', () => {
    expect(objectStoreOrigin({} as NodeJS.ProcessEnv)).toBeNull()
    expect(objectStoreOrigin({ OBJECT_STORE_BUCKET: 'media', OBJECT_STORE_REGION: 'us-east-1' } as unknown as NodeJS.ProcessEnv)).toBe('https://media.s3.us-east-1.amazonaws.com')
    expect(objectStoreOrigin({ OBJECT_STORE_BUCKET: 'media', OBJECT_STORE_ENDPOINT: 'https://abc.supabase.co/storage/v1/s3', OBJECT_STORE_FORCE_PATH_STYLE: 'true' } as unknown as NodeJS.ProcessEnv)).toBe('https://abc.supabase.co')
    expect(objectStoreOrigin({ OBJECT_STORE_BUCKET: 'media', OBJECT_STORE_ENDPOINT: 'https://r2.example.com' } as unknown as NodeJS.ProcessEnv)).toBe('https://media.r2.example.com')
    expect(objectStoreOrigin({ OBJECT_STORE_BUCKET: 'media', OBJECT_STORE_ENDPOINT: 'http://insecure' } as unknown as NodeJS.ProcessEnv)).toBeNull()
  })

  it('signs uploads bound to the declared type and length, and short reads', async () => {
    const store = createObjectStore({ bucket: 'media', region: 'us-east-1', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret', forcePathStyle: false })
    const put = new URL(await store.presignPut({ key: `videos/${COURSE}/${MEDIA}.mp4`, contentType: 'video/mp4', contentLength: 1234 }))
    expect(put.hostname).toBe('media.s3.us-east-1.amazonaws.com')
    expect(put.searchParams.get('X-Amz-SignedHeaders')).toMatch(/content-length/)
    expect(put.searchParams.get('X-Amz-SignedHeaders')).toMatch(/content-type/)
    expect(Number(put.searchParams.get('X-Amz-Expires'))).toBeLessThanOrEqual(600)
    const get = new URL(await store.presignGet({ key: 'a/b.png', expiresInSeconds: 99999 }))
    expect(Number(get.searchParams.get('X-Amz-Expires'))).toBe(900)
  })
})

describe('createUpload', () => {
  it('refuses a course the uploader cannot edit', async () => {
    p.coachCourse.findUnique.mockResolvedValue({ ownerUserId: 'someone-else', status: 'DRAFT' })
    await expect(createUpload(coach, { purpose: 'course-image', scopeId: COURSE, contentType: 'image/png', sizeBytes: 5, originalName: 'a.png' }, fakeStore())).rejects.toMatchObject({ status: 404 })
    expect(p.mediaObject.create).not.toHaveBeenCalled()
  })

  it('refuses a course that is locked for review', async () => {
    p.coachCourse.findUnique.mockResolvedValue({ ownerUserId: 'coach-1', status: 'IN_REVIEW' })
    await expect(createUpload(coach, { purpose: 'course-image', scopeId: COURSE, contentType: 'image/png', sizeBytes: 5, originalName: 'a.png' }, fakeStore())).rejects.toMatchObject({ status: 409 })
  })

  it('refuses a disallowed type before touching the database', async () => {
    await expect(createUpload(coach, { purpose: 'course-image', scopeId: COURSE, contentType: 'text/html', sizeBytes: 5, originalName: 'a.html' }, fakeStore())).rejects.toBeInstanceOf(MediaError)
    expect(p.coachCourse.findUnique).not.toHaveBeenCalled()
  })

  it('records a pending object and returns a presigned PUT', async () => {
    p.coachCourse.findUnique.mockResolvedValue({ ownerUserId: 'coach-1', status: 'DRAFT' })
    const store = fakeStore()
    const res = await createUpload(coach, { purpose: 'course-video', scopeId: COURSE, contentType: 'video/mp4', sizeBytes: 500, originalName: '../../x.mp4' }, store)
    const data = p.mediaObject.create.mock.calls[0][0].data
    expect(data).toMatchObject({ ownerUserId: 'coach-1', purpose: 'course-video', scopeId: COURSE, contentType: 'video/mp4', sizeBytes: 500, originalName: 'x.mp4' })
    expect(data.key).toBe(`videos/${COURSE}/${data.id}.mp4`)
    expect(store.presignPut).toHaveBeenCalledWith({ key: data.key, contentType: 'video/mp4', contentLength: 500 })
    expect(res).toMatchObject({ mediaId: data.id, uploadUrl: 'https://store/put?sig', headers: { 'Content-Type': 'video/mp4' } })
  })
})

describe('completeUpload', () => {
  const pending = { id: MEDIA, ownerUserId: 'coach-1', key: 'k', contentType: 'image/png', sizeBytes: 100, status: 'PENDING' }

  it('only the uploader can complete', async () => {
    p.mediaObject.findUnique.mockResolvedValue(pending)
    await expect(completeUpload(stranger, MEDIA, fakeStore())).rejects.toMatchObject({ status: 404 })
  })

  it('rejects and deletes an object that does not match what was declared', async () => {
    p.mediaObject.findUnique.mockResolvedValue(pending)
    const store = fakeStore({ head: jest.fn().mockResolvedValue({ contentType: 'text/html', contentLength: 100 }) })
    await expect(completeUpload(coach, MEDIA, store)).rejects.toMatchObject({ status: 400 })
    expect(p.mediaObject.update).toHaveBeenCalledWith({ where: { id: MEDIA }, data: { status: 'REJECTED' } })
    expect(store.delete).toHaveBeenCalledWith('k')
  })

  it('waits for an upload that has not landed', async () => {
    p.mediaObject.findUnique.mockResolvedValue(pending)
    await expect(completeUpload(coach, MEDIA, fakeStore({ head: jest.fn().mockResolvedValue(null) }))).rejects.toMatchObject({ status: 409 })
  })

  it('marks a matching upload READY', async () => {
    p.mediaObject.findUnique.mockResolvedValue(pending)
    await expect(completeUpload(coach, MEDIA, fakeStore({ head: jest.fn().mockResolvedValue({ contentType: 'image/png', contentLength: 100 }) }))).resolves.toEqual({ mediaId: MEDIA, status: 'READY' })
    expect(p.mediaObject.update).toHaveBeenCalledWith({ where: { id: MEDIA }, data: { status: 'READY' } })
  })
})

describe('canReadMedia', () => {
  const media = { id: MEDIA, ownerUserId: 'coach-1', purpose: 'course-image', scopeId: COURSE, status: 'READY' }

  it('never serves an unfinished upload', async () => {
    expect(await canReadMedia(coach, { ...media, status: 'PENDING' })).toBe(false)
  })

  it('serves the uploader and course editors', async () => {
    expect(await canReadMedia(coach, media)).toBe(true)
    p.coachCourse.findUnique.mockResolvedValue({ ownerUserId: 'coach-1', status: 'DRAFT', visibility: 'PUBLIC', thumbnailMediaId: null })
    expect(await canReadMedia({ userId: 'admin', role: 'ADMIN' }, { ...media, ownerUserId: 'someone' })).toBe(true)
  })

  it('makes only the live release cover of a non-private course public', async () => {
    const live = { ownerUserId: 'coach-1', status: 'PUBLISHED', visibility: 'PUBLIC', thumbnailMediaId: MEDIA, liveReleaseId: 'rel', id: COURSE }
    p.coachCourse.findUnique.mockResolvedValue(live)
    p.coachCourseRelease.findUnique.mockResolvedValue({ snapshot: { course: { thumbnailMediaId: MEDIA } } })
    expect(await canReadMedia(null, media)).toBe(true)
    p.coachCourseRelease.findUnique.mockResolvedValue({ snapshot: { course: { thumbnailMediaId: 'another' } } })
    expect(await canReadMedia(null, media)).toBe(false)
    p.coachCourse.findUnique.mockResolvedValue({ ...live, visibility: 'PRIVATE' })
    expect(await canReadMedia(null, media)).toBe(false)
    p.coachCourse.findUnique.mockResolvedValue({ ...live, liveReleaseId: null })
    expect(await canReadMedia(stranger, media)).toBe(false)
    p.coachCourse.findUnique.mockResolvedValue({ ...live, status: 'ARCHIVED' })
    expect(await canReadMedia(null, media)).toBe(false)
  })

  it('serves every course file to an enrolled student, and nothing to others', async () => {
    const video = { ...media, purpose: 'course-video' }
    p.coachCourse.findUnique.mockResolvedValue({ ownerUserId: 'coach-1', status: 'DRAFT', visibility: 'PUBLIC', thumbnailMediaId: null, liveReleaseId: null, id: COURSE })
    p.coachCourseEnrollment.count.mockResolvedValue(1)
    expect(await canReadMedia(stranger, video)).toBe(true)
    expect(p.coachCourseEnrollment.count).toHaveBeenCalledWith({ where: { courseId: COURSE, userId: 'x', status: 'ACTIVE' } })
    p.coachCourseEnrollment.count.mockResolvedValue(0)
    expect(await canReadMedia(stranger, video)).toBe(false)
  })

  it('answers not found rather than forbidden', async () => {
    p.mediaObject.findUnique.mockResolvedValue({ ...media, ownerUserId: 'someone' })
    p.coachCourse.findUnique.mockResolvedValue({ ownerUserId: 'someone', status: 'DRAFT', visibility: 'PUBLIC', thumbnailMediaId: null })
    await expect(signedReadUrl(stranger, MEDIA, fakeStore())).rejects.toMatchObject({ status: 404 })
    await expect(signedReadUrl(stranger, 'nope', fakeStore())).rejects.toMatchObject({ status: 404 })
  })
})

describe('cleanup', () => {
  it('purges stale uploads and reports counts', async () => {
    p.mediaObject.findMany.mockResolvedValue([{ id: 'a', key: 'ka' }, { id: 'b', key: 'kb' }])
    const store = fakeStore({ delete: jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('down')) })
    await expect(purgeStalePendingUploads(store, Date.now())).resolves.toEqual({ examined: 2, removed: 1 })
    expect(p.mediaObject.delete).toHaveBeenCalledTimes(1)
  })

  it('removes every file of a deleted course', async () => {
    p.mediaObject.findMany.mockResolvedValue([{ id: 'a', key: 'ka' }])
    await expect(purgeCourseMedia(COURSE, fakeStore())).resolves.toEqual({ removed: 1 })
    expect(p.mediaObject.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['a'] } } })
  })
})
