/**
 * Caption tracks for uploaded videos (WCAG 1.2.2 Captions, Prerecorded).
 *
 * A caption file is its own MediaObject (purpose 'video-captions'), linked from
 * the VIDEO's row by captionsMediaId. That keeps one rule for every surface: a
 * course lesson, a testimony, a community post or a chat attachment all show
 * the same <track>, served by /api/media/objects/<videoId>/captions, and a
 * viewer may read the captions exactly when they may watch the video.
 *
 * Captions are always stored as WebVTT that this module produced. An upload
 * (WebVTT or SRT) is parsed cue by cue and re-emitted: markup is stripped from
 * cue text, NOTE/STYLE/REGION blocks are dropped, and anything that is not a
 * well-formed cue is rejected. The browser renders <track> text as text, never
 * HTML, but nothing raw from a member is ever stored or served back.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { canEditCourse, type CourseActor } from '@/lib/course-builder/permissions'
import { objectStore, type ObjectStore } from './object-store'
import { canReadMedia, createServerUpload, MediaError } from './media-service'
import { maxBytesFor } from './media-policy'

export const MAX_CUES = 5000
const MAX_CUE_TEXT = 1000

export type Cue = { start: number; end: number; text: string }

const TIME_RE = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/

/** "00:01:02.345" / "01:02,345" -> seconds. Null when malformed. */
export function parseTimestamp(raw: string): number | null {
  const m = TIME_RE.exec(raw.trim())
  if (!m) return null
  const [, h, mm, ss, frac] = m
  const minutes = Number(mm)
  const seconds = Number(ss)
  if (minutes > 59 || seconds > 59) return null
  return Number(h ?? 0) * 3600 + minutes * 60 + seconds + Number(frac.padEnd(3, '0')) / 1000
}

export function formatTimestamp(total: number): string {
  const ms = Math.round(total * 1000)
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const s = Math.floor((ms % 60_000) / 1000)
  const f = ms % 1000
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(f, 3)}`
}

/** Cue text as plain text: tags and their contents' markup removed, entities decoded, controls dropped. */
export function cleanCueText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_CUE_TEXT)
}

export class CaptionFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CaptionFormatError'
  }
}

/**
 * Parse a WebVTT or SRT caption file into cues. Throws CaptionFormatError with
 * a message a coach can act on.
 */
export function parseCaptions(input: string): Cue[] {
  const text = input.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  if (!text.trim()) throw new CaptionFormatError('The caption file is empty.')
  const isVtt = /^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(text)
  const blocks = text.split(/\n{2,}/)
  if (isVtt) blocks.shift() // the WEBVTT header block

  const cues: Cue[] = []
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.replace(/\s+$/, ''))
    while (lines.length && !lines[0]) lines.shift()
    if (!lines.length) continue
    if (isVtt && /^(NOTE|STYLE|REGION)(\s|$)/.test(lines[0])) continue
    const timingIndex = lines.findIndex((l) => l.includes('-->'))
    // An identifier (SRT index or VTT cue id) may precede the timing line; nothing else may.
    if (timingIndex < 0 || timingIndex > 1) {
      throw new CaptionFormatError(`Could not read this caption block: "${lines[0].slice(0, 60)}". Each caption needs a "00:00:01.000 --> 00:00:03.000" line.`)
    }
    const [startRaw, rest] = lines[timingIndex].split('-->')
    const endRaw = (rest ?? '').trim().split(/\s+/)[0] ?? '' // drop VTT cue settings
    const start = parseTimestamp(startRaw)
    const end = parseTimestamp(endRaw)
    if (start === null || end === null) {
      throw new CaptionFormatError(`"${lines[timingIndex].slice(0, 60)}" is not a valid caption time.`)
    }
    if (end <= start) throw new CaptionFormatError(`A caption ends before it starts (${lines[timingIndex].trim()}).`)
    const cueText = cleanCueText(lines.slice(timingIndex + 1).join('\n'))
    if (!cueText) continue
    cues.push({ start, end, text: cueText })
    if (cues.length > MAX_CUES) throw new CaptionFormatError(`A caption file can have at most ${MAX_CUES} captions.`)
  }
  if (!cues.length) throw new CaptionFormatError('No captions were found. Upload a WebVTT (.vtt) or SubRip (.srt) file.')
  return cues
}

export function toWebVtt(cues: Cue[]): string {
  const body = cues.map((c) => `${formatTimestamp(c.start)} --> ${formatTimestamp(c.end)}\n${c.text}`).join('\n\n')
  return `WEBVTT\n\n${body}\n`
}

/** Parse an upload and return clean WebVTT. */
export function normalizeCaptions(input: string): string {
  return toWebVtt(parseCaptions(input))
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function loadVideo(videoMediaId: string) {
  if (!UUID_RE.test(videoMediaId)) throw new MediaError(404, 'Video not found.')
  const video = await prisma.mediaObject.findUnique({ where: { id: videoMediaId } })
  if (!video || video.status !== 'READY' || !video.contentType.startsWith('video/')) {
    throw new MediaError(404, 'Video not found.')
  }
  return video
}

/** The uploader, or -- for a course video -- anyone who may edit that course. */
async function assertCanCaption(actor: CourseActor, video: { ownerUserId: string; purpose: string; scopeId: string | null }) {
  if (video.ownerUserId === actor.userId) return
  if (video.purpose.startsWith('course-') && video.scopeId) {
    const course = await prisma.coachCourse.findUnique({ where: { id: video.scopeId }, select: { ownerUserId: true } })
    if (course && canEditCourse(actor, course)) return
  }
  throw new MediaError(404, 'Video not found.')
}

async function deleteCaptionObject(id: string, store: ObjectStore) {
  const old = await prisma.mediaObject.findUnique({ where: { id }, select: { id: true, key: true } })
  if (!old) return
  await store.delete(old.key).catch(() => undefined)
  await prisma.mediaObject.delete({ where: { id: old.id } }).catch(() => undefined)
}

/** Attach (or replace) a video's captions. Returns the cue count. */
export async function attachCaptions(
  actor: CourseActor,
  videoMediaId: string,
  raw: string,
  store: ObjectStore = objectStore(),
): Promise<{ cues: number }> {
  const video = await loadVideo(videoMediaId)
  await assertCanCaption(actor, video)

  if (Buffer.byteLength(raw, 'utf8') > maxBytesFor('video-captions')) {
    throw new MediaError(400, 'The caption file is too large.')
  }
  let vtt: string
  let cues: number
  try {
    const parsed = parseCaptions(raw)
    cues = parsed.length
    vtt = toWebVtt(parsed)
  } catch (err) {
    if (err instanceof CaptionFormatError) throw new MediaError(400, err.message)
    throw err
  }

  const { mediaId } = await createServerUpload(
    actor,
    {
      purpose: 'video-captions',
      scopeId: actor.userId,
      contentType: 'text/vtt',
      bytes: new TextEncoder().encode(vtt),
      originalName: `${video.originalName.replace(/\.[^.]+$/, '')}.vtt`,
    },
    store,
  )
  await prisma.mediaObject.update({ where: { id: video.id }, data: { captionsMediaId: mediaId } })
  if (video.captionsMediaId) await deleteCaptionObject(video.captionsMediaId, store)
  return { cues }
}

export async function removeCaptions(actor: CourseActor, videoMediaId: string, store: ObjectStore = objectStore()) {
  const video = await loadVideo(videoMediaId)
  await assertCanCaption(actor, video)
  if (!video.captionsMediaId) return
  await prisma.mediaObject.update({ where: { id: video.id }, data: { captionsMediaId: null } })
  await deleteCaptionObject(video.captionsMediaId, store)
}

/**
 * A video's captions as WebVTT, for anyone allowed to watch the video; null
 * when it has none. Not-found and not-allowed look the same to the caller.
 */
export async function readCaptions(
  viewer: CourseActor | null,
  videoMediaId: string,
  store: ObjectStore = objectStore(),
): Promise<string | null> {
  const video = await loadVideo(videoMediaId)
  if (!(await canReadMedia(viewer, video))) throw new MediaError(404, 'Video not found.')
  if (!video.captionsMediaId) return null
  const captions = await prisma.mediaObject.findUnique({ where: { id: video.captionsMediaId } })
  if (!captions || captions.status !== 'READY' || captions.purpose !== 'video-captions') return null
  return new TextDecoder().decode(await store.getBytes(captions.key))
}

/** Whether a video has captions, without reading them. For the editor UI. */
export async function captionStatus(viewer: CourseActor | null, videoMediaId: string) {
  const video = await loadVideo(videoMediaId)
  if (!(await canReadMedia(viewer, video))) throw new MediaError(404, 'Video not found.')
  return { hasCaptions: Boolean(video.captionsMediaId) }
}

/** Remove the caption objects of videos that are being deleted (best effort for storage). */
export async function purgeCaptionsOf(videoIds: string[], store: ObjectStore = objectStore()) {
  if (!videoIds.length) return
  const rows = await prisma.mediaObject.findMany({
    where: { id: { in: videoIds }, captionsMediaId: { not: null } },
    select: { captionsMediaId: true },
  })
  for (const r of rows) if (r.captionsMediaId) await deleteCaptionObject(r.captionsMediaId, store)
}
