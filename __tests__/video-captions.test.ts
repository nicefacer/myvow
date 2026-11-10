/**
 * @jest-environment node
 *
 * Video captions: parsing/cleaning (WebVTT and SRT in, clean WebVTT out) and
 * the attach/read/remove rules (who may caption a video, and that captions are
 * readable exactly when the video is).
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
import { attachCaptions, cleanCueText, normalizeCaptions, parseCaptions, readCaptions, removeCaptions } from '@/lib/storage/captions'
import { MediaError, purgeCourseMedia } from '@/lib/storage/media-service'
import { EGRESS_ONLY_PURPOSES, checkUpload } from '@/lib/storage/media-policy'
import type { ObjectStore } from '@/lib/storage/object-store'

const p = prisma as any
const COURSE = '11111111-1111-4111-8111-111111111111'
const VIDEO = '22222222-2222-4222-8222-222222222222'
const OLD_CAPS = '33333333-3333-4333-8333-333333333333'
const owner = { userId: 'cowner0000000000000000001', role: 'COACH' as const }
const editor = { userId: 'ceditor000000000000000001', role: 'ADMIN' as const }
const stranger = { userId: 'cstranger0000000000000001', role: 'MEMBER' as const }

function fakeStore(): ObjectStore & { [k: string]: jest.Mock } {
  return {
    presignPut: jest.fn(),
    presignGet: jest.fn(),
    head: jest.fn(),
    getBytes: jest.fn(),
    putBytes: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(undefined),
  } as never
}

function video(over: Record<string, unknown> = {}) {
  return {
    id: VIDEO,
    ownerUserId: owner.userId,
    purpose: 'course-video',
    scopeId: COURSE,
    key: `videos/${COURSE}/${VIDEO}.mp4`,
    contentType: 'video/mp4',
    sizeBytes: 100,
    originalName: 'Lesson 1.mp4',
    status: 'READY',
    captionsMediaId: null,
    ...over,
  }
}

const VTT = `WEBVTT Kind: captions

NOTE written by the coach

1
00:00:01.000 --> 00:00:03.500 align:start
<v Coach>Welcome</v> to <b>week one</b>.

00:00:04.000 --> 00:00:06.000
Let us pray.
`

const SRT = `1
00:00:01,000 --> 00:00:02,000
Hello

2
00:00:02,500 --> 00:00:04,000
World &amp; friends
`

beforeEach(() => {
  jest.clearAllMocks()
  p.mediaObject.delete.mockResolvedValue({})
  p.mediaObject.update.mockResolvedValue({})
  p.mediaObject.create.mockResolvedValue({})
})

describe('caption parsing', () => {
  it('re-emits WebVTT with markup, settings, ids and NOTE blocks removed', () => {
    expect(normalizeCaptions(VTT)).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nWelcome to week one.\n\n00:00:04.000 --> 00:00:06.000\nLet us pray.\n',
    )
  })

  it('converts SRT (comma decimals, CRLF, BOM) to WebVTT', () => {
    const out = normalizeCaptions('﻿' + SRT.replace(/\n/g, '\r\n'))
    expect(out).toBe('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n\n00:00:02.500 --> 00:00:04.000\nWorld & friends\n')
  })

  it('never lets script or HTML survive into a cue', () => {
    expect(cleanCueText('<script>alert(1)</script>hi <img src=x onerror=y>')).toBe('alert(1)hi')
  })

  it('rejects files that are not captions, with a message that says why', () => {
    expect(() => parseCaptions('')).toThrow('empty')
    expect(() => parseCaptions('just some text\nwith no timings')).toThrow('00:00:01.000 --> 00:00:03.000')
    expect(() => parseCaptions('00:00:05.000 --> 00:00:01.000\nbackwards')).toThrow('ends before it starts')
    expect(() => parseCaptions('00:00:99.000 --> 00:01:00.000\nbad')).toThrow('not a valid caption time')
    expect(() => parseCaptions('WEBVTT\n\nNOTE only a note')).toThrow('No captions')
  })

  it('the captions purpose is server-written only and WebVTT only', () => {
    expect(EGRESS_ONLY_PURPOSES.has('video-captions')).toBe(true)
    expect(checkUpload({ purpose: 'video-captions', contentType: 'text/html', sizeBytes: 10 }).ok).toBe(false)
    expect(checkUpload({ purpose: 'video-captions', contentType: 'text/vtt', sizeBytes: 600 * 1024 }).ok).toBe(false)
  })
})

describe('attaching captions', () => {
  it('lets the uploader caption their video, storing clean WebVTT and replacing old captions', async () => {
    p.mediaObject.findUnique.mockImplementation(({ where }: any) =>
      where.id === VIDEO ? video({ captionsMediaId: OLD_CAPS }) : { id: OLD_CAPS, key: 'video-captions/old.vtt' },
    )
    const store = fakeStore()
    await expect(attachCaptions(owner, VIDEO, SRT, store)).resolves.toEqual({ cues: 2 })

    const put = store.putBytes.mock.calls[0][0]
    expect(put.contentType).toBe('text/vtt')
    expect(new TextDecoder().decode(put.bytes)).toMatch(/^WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello/)
    expect(p.mediaObject.create.mock.calls[0][0].data).toMatchObject({ purpose: 'video-captions', ownerUserId: owner.userId, originalName: 'Lesson 1.vtt' })
    const newId = p.mediaObject.create.mock.calls[0][0].data.id
    expect(p.mediaObject.update).toHaveBeenCalledWith({ where: { id: VIDEO }, data: { captionsMediaId: newId } })
    expect(store.delete).toHaveBeenCalledWith('video-captions/old.vtt')
  })

  it('lets an editor of the course caption a course video', async () => {
    p.mediaObject.findUnique.mockResolvedValue(video())
    p.coachCourse.findUnique.mockResolvedValue({ ownerUserId: owner.userId })
    await expect(attachCaptions(editor, VIDEO, SRT, fakeStore())).resolves.toEqual({ cues: 2 })
  })

  it('refuses anyone else, and anything that is not a ready video, as not found', async () => {
    p.mediaObject.findUnique.mockResolvedValue(video({ purpose: 'community-video', scopeId: 'croom' }))
    await expect(attachCaptions(stranger, VIDEO, SRT, fakeStore())).rejects.toMatchObject({ status: 404 })

    p.mediaObject.findUnique.mockResolvedValue(video({ contentType: 'image/png' }))
    await expect(attachCaptions(owner, VIDEO, SRT, fakeStore())).rejects.toMatchObject({ status: 404 })

    p.mediaObject.findUnique.mockResolvedValue(video({ status: 'PENDING' }))
    await expect(attachCaptions(owner, VIDEO, SRT, fakeStore())).rejects.toMatchObject({ status: 404 })

    await expect(attachCaptions(owner, 'not-a-uuid', SRT, fakeStore())).rejects.toBeInstanceOf(MediaError)
  })

  it('turns a malformed file into a 400 with the parser message', async () => {
    p.mediaObject.findUnique.mockResolvedValue(video())
    await expect(attachCaptions(owner, VIDEO, 'nonsense', fakeStore())).rejects.toMatchObject({ status: 400 })
    expect(p.mediaObject.create).not.toHaveBeenCalled()
  })

  it('removes captions and their stored file', async () => {
    p.mediaObject.findUnique.mockImplementation(({ where }: any) =>
      where.id === VIDEO ? video({ captionsMediaId: OLD_CAPS }) : { id: OLD_CAPS, key: 'video-captions/old.vtt' },
    )
    const store = fakeStore()
    await removeCaptions(owner, VIDEO, store)
    expect(p.mediaObject.update).toHaveBeenCalledWith({ where: { id: VIDEO }, data: { captionsMediaId: null } })
    expect(store.delete).toHaveBeenCalledWith('video-captions/old.vtt')
  })
})

describe('reading captions', () => {
  it('serves them to whoever may watch the video, and 404s for everyone else', async () => {
    p.mediaObject.findUnique.mockImplementation(({ where }: any) =>
      where.id === VIDEO
        ? video({ purpose: 'community-video', scopeId: 'croom', captionsMediaId: OLD_CAPS })
        : { id: OLD_CAPS, key: 'video-captions/c.vtt', status: 'READY', purpose: 'video-captions' },
    )
    const store = fakeStore()
    store.getBytes.mockResolvedValue(new TextEncoder().encode('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n'))
    // Community video: any signed-in member may watch, so may read captions.
    await expect(readCaptions(stranger, VIDEO, store)).resolves.toContain('Hi')
    // Signed out: the video is not readable, so neither are its captions.
    await expect(readCaptions(null, VIDEO, store)).rejects.toMatchObject({ status: 404 })
  })

  it('returns null when the video has no captions', async () => {
    p.mediaObject.findUnique.mockResolvedValue(video({ purpose: 'community-video', scopeId: 'croom' }))
    await expect(readCaptions(stranger, VIDEO, fakeStore())).resolves.toBeNull()
  })
})

describe('deleting a course', () => {
  it('also deletes the caption tracks of its videos', async () => {
    p.mediaObject.findMany
      .mockResolvedValueOnce([{ id: VIDEO, key: 'videos/v.mp4', captionsMediaId: OLD_CAPS }])
      .mockResolvedValueOnce([{ id: OLD_CAPS, key: 'video-captions/c.vtt' }])
    p.mediaObject.deleteMany.mockResolvedValue({ count: 2 })
    const store = fakeStore()
    await expect(purgeCourseMedia(COURSE, store)).resolves.toEqual({ removed: 2 })
    expect(store.delete).toHaveBeenCalledWith('video-captions/c.vtt')
    expect(p.mediaObject.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [VIDEO, OLD_CAPS] } } })
  })
})
