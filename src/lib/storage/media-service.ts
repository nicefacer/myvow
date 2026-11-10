/**
 * Upload and read flows for MediaObject, on top of the object store.
 *
 * Every purpose is scoped: a course image or video is uploaded FOR a course,
 * and only someone who may edit that course can upload to it. Reads are
 * decided per purpose by canReadMedia().
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { randomUUID } from 'crypto'
import { prisma } from '@/lib/prisma'
import { canEditCourse, type CourseActor } from '@/lib/course-builder/permissions'
import { EDITABLE_STATUSES } from '@/lib/course-builder/repository'
import { detectMediaType } from '@/lib/media-library'
import { objectStore, type ObjectStore } from './object-store'
import { checkUpload, mediaKey, MEDIA_PURPOSES, safeOriginalName, type MediaPurpose } from './media-policy'

export class MediaError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'MediaError'
    this.status = status
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function assertCanUploadTo(actor: CourseActor, purpose: MediaPurpose, scopeId: string) {
  const scope = MEDIA_PURPOSES[purpose].scope
  if (scope === 'course') {
    if (!UUID_RE.test(scopeId)) throw new MediaError(404, 'Course not found.')
    const course = await prisma.coachCourse.findUnique({
      where: { id: scopeId },
      select: { ownerUserId: true, status: true },
    })
    if (!course || !canEditCourse(actor, course)) throw new MediaError(404, 'Course not found.')
    if (!EDITABLE_STATUSES.has(course.status)) {
      throw new MediaError(409, 'This course cannot be changed in its current state.')
    }
  } else if (scope === 'coach-product') {
    // Only the coach who owns the product's profile may upload to it. Resolved
    // by profile.userId rather than a role check, so an admin cannot silently
    // add media to someone else's storefront.
    const product = await prisma.coachProduct.findUnique({
      where: { id: scopeId },
      select: { profile: { select: { userId: true } } },
    })
    if (!product || product.profile.userId !== actor.userId) {
      throw new MediaError(404, 'Product not found.')
    }
  } else if (scope === 'coach-profile') {
    // scopeId is the coach's own profile id (e.g. credential proof uploads).
    const profile = await prisma.coachProfile.findUnique({
      where: { id: scopeId },
      select: { userId: true },
    })
    if (!profile || profile.userId !== actor.userId) {
      throw new MediaError(404, 'Profile not found.')
    }
  } else if (scope === 'community-room') {
    // scopeId is a community room id. Any signed-in member may upload to an
    // existing, active room they are not banned from -- membership itself is
    // not tracked here, matching the room's own posting rules.
    const room = await prisma.covenantCommunityRoom.findUnique({
      where: { id: scopeId },
      select: { activeStatus: true },
    })
    if (!room || !room.activeStatus) throw new MediaError(404, 'Room not found.')
    const banned = await prisma.covenantCommunityRoomBan.findUnique({
      where: { roomId_userId: { roomId: scopeId, userId: actor.userId } },
    })
    if (banned) throw new MediaError(404, 'Room not found.')
  } else if (scope === 'conversation') {
    // scopeId is a Conversation id; only its participants may upload to it.
    // A non-participant gets the same 404 as a missing conversation.
    const participant = await prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: scopeId, userId: actor.userId } },
      select: { id: true },
    })
    if (!participant) throw new MediaError(404, 'Conversation not found.')
  } else if (scope === 'author') {
    // scopeId is the uploader's own user id: you may only upload into your own
    // author folder. Anyone else gets the same 404 as a missing target.
    if (scopeId.toLowerCase() !== actor.userId.toLowerCase()) throw new MediaError(404, 'Not found.')
  } else if (scope === 'coach-forum') {
    // scopeId is a CoachForum id (a cuid). Only the coach who owns that forum
    // (resolved via profile.userId, not a role check) may upload its logo.
    const forum = await prisma.coachForum.findUnique({
      where: { id: scopeId },
      select: { profile: { select: { userId: true } } },
    })
    if (!forum || forum.profile.userId !== actor.userId) throw new MediaError(404, 'Forum not found.')
  } else if (scope === 'shop-product') {
    // Slice 23: scopeId is a shop Product id. Its seller may upload to it; an
    // admin may upload to MyVow's own listings (sellerUserId NULL) only, so an
    // admin cannot silently change what another seller sells.
    const product = await prisma.product.findUnique({ where: { id: scopeId }, select: { sellerUserId: true } })
    const isAdmin = actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN'
    const allowed = product && (product.sellerUserId === actor.userId || (product.sellerUserId === null && isAdmin))
    if (!allowed) throw new MediaError(404, 'Product not found.')
  }
}

export async function createUpload(
  actor: CourseActor,
  input: { purpose: MediaPurpose; scopeId: string; contentType: string; sizeBytes: number; originalName: string },
  store: ObjectStore = objectStore()
) {
  const check = checkUpload({ purpose: input.purpose, contentType: input.contentType, sizeBytes: input.sizeBytes })
  if (!check.ok) throw new MediaError(400, check.error)
  await assertCanUploadTo(actor, input.purpose, input.scopeId)

  const id = randomUUID()
  const contentType = input.contentType.toLowerCase().split(';')[0].trim()
  const key = mediaKey({ purpose: input.purpose, scopeId: input.scopeId, objectId: id, extension: check.extension })
  await prisma.mediaObject.create({
    data: {
      id,
      ownerUserId: actor.userId,
      purpose: input.purpose,
      scopeId: input.scopeId.toLowerCase(),
      key,
      contentType,
      sizeBytes: input.sizeBytes,
      originalName: safeOriginalName(input.originalName),
    },
  })
  const uploadUrl = await store.presignPut({ key, contentType, contentLength: input.sizeBytes })
  return {
    mediaId: id,
    uploadUrl,
    /** The browser must send exactly these headers with its PUT. */
    headers: { 'Content-Type': contentType },
  }
}

/**
 * Store bytes the SERVER produced (e.g. an AI-generated image) without a
 * browser round trip: the same policy and scope checks as createUpload, then a
 * direct put and an immediate READY. Never fetches or stores an external URL;
 * the caller hands over the bytes. If the put fails the row is removed.
 */
export async function createServerUpload(
  actor: CourseActor,
  input: { purpose: MediaPurpose; scopeId: string; contentType: string; bytes: Uint8Array; originalName: string },
  store: ObjectStore = objectStore()
) {
  const sizeBytes = input.bytes.byteLength
  const check = checkUpload({ purpose: input.purpose, contentType: input.contentType, sizeBytes })
  if (!check.ok) throw new MediaError(400, check.error)
  await assertCanUploadTo(actor, input.purpose, input.scopeId)

  const contentType = input.contentType.toLowerCase().split(';')[0].trim()
  if (input.purpose === 'blog-ai-image') {
    // This purpose is publicly readable, so never trust the declared type: the
    // bytes themselves must be a JPEG/PNG/WebP that matches it.
    const detected = detectMediaType(input.bytes)
    if (!detected || detected !== contentType || !Object.prototype.hasOwnProperty.call(MEDIA_PURPOSES[input.purpose].types, detected)) {
      throw new MediaError(400, 'The generated file is not a valid image.')
    }
  }

  const id = randomUUID()
  const key = mediaKey({ purpose: input.purpose, scopeId: input.scopeId, objectId: id, extension: check.extension })
  await prisma.mediaObject.create({
    data: {
      id,
      ownerUserId: actor.userId,
      purpose: input.purpose,
      scopeId: input.scopeId.toLowerCase(),
      key,
      contentType,
      sizeBytes,
      originalName: safeOriginalName(input.originalName),
    },
  })
  try {
    await store.putBytes({ key, contentType, bytes: input.bytes })
  } catch (err) {
    await prisma.mediaObject.delete({ where: { id } }).catch(() => undefined)
    throw err
  }
  await prisma.mediaObject.update({ where: { id }, data: { status: 'READY' } })
  return { mediaId: id }
}

/**
 * Confirm the browser's upload landed and matches what was declared. A
 * mismatch (a different type or size than the one we signed for) is rejected
 * and the object deleted, so nothing unvetted is ever served.
 */
export async function completeUpload(actor: CourseActor, mediaId: string, store: ObjectStore = objectStore()) {
  if (!UUID_RE.test(mediaId)) throw new MediaError(404, 'Upload not found.')
  const media = await prisma.mediaObject.findUnique({ where: { id: mediaId } })
  if (!media || media.ownerUserId !== actor.userId) throw new MediaError(404, 'Upload not found.')
  if (media.status === 'READY') return { mediaId, status: 'READY' as const }
  if (media.status === 'REJECTED') throw new MediaError(409, 'This upload was rejected. Upload the file again.')

  const head = await store.head(media.key)
  if (!head) throw new MediaError(409, 'The file has not finished uploading yet.')
  const typeMatches = (head.contentType ?? '').toLowerCase().split(';')[0].trim() === media.contentType
  if (!typeMatches || head.contentLength !== media.sizeBytes) {
    await prisma.mediaObject.update({ where: { id: mediaId }, data: { status: 'REJECTED' } })
    await store.delete(media.key).catch(() => undefined)
    throw new MediaError(400, 'The uploaded file did not match what was expected. Upload it again.')
  }
  await prisma.mediaObject.update({ where: { id: mediaId }, data: { status: 'READY' } })
  return { mediaId, status: 'READY' as const }
}

/** Who may read a file. Extend per purpose as new surfaces add media. */
export async function canReadMedia(
  viewer: CourseActor | null,
  media: { id: string; ownerUserId: string; purpose: string; scopeId: string | null; status: string }
): Promise<boolean> {
  if (media.status !== 'READY') return false
  if (viewer && viewer.userId === media.ownerUserId) return true
  if (media.purpose.startsWith('course-') && media.scopeId) {
    const course = await prisma.coachCourse.findUnique({
      where: { id: media.scopeId },
      select: { id: true, ownerUserId: true, status: true, visibility: true, thumbnailMediaId: true, liveReleaseId: true },
    })
    if (!course) return false
    if (viewer && canEditCourse(viewer, course)) return true
    // Enrolled students may read the course's files.
    if (viewer) {
      const enrolled = await prisma.coachCourseEnrollment.count({
        where: { courseId: course.id, userId: viewer.userId, status: 'ACTIVE' },
      })
      if (enrolled > 0) return true
    }
    // A live, listed-or-unlisted course's cover image is public: marketplace
    // cards show it to people who have not bought the course. The cover is
    // the one in the LIVE release, which can differ from the draft's.
    if (course.liveReleaseId && course.visibility !== 'PRIVATE' && course.status !== 'ARCHIVED') {
      const release = await prisma.coachCourseRelease.findUnique({ where: { id: course.liveReleaseId }, select: { snapshot: true } })
      const cover = (release?.snapshot as { course?: { thumbnailMediaId?: unknown } } | null)?.course?.thumbnailMediaId
      return cover === media.id
    }
    return false
  }
  if (media.purpose.startsWith('coach-product-') && media.scopeId) {
    // A product's media is public once the product is PUBLISHED (the gallery on
    // its public page); otherwise only its owner (handled above) may read it.
    const product = await prisma.coachProduct.findUnique({
      where: { id: media.scopeId },
      select: { visibility: true },
    })
    return product?.visibility === 'PUBLISHED'
  }
  if (media.purpose === 'shop-product-image' && media.scopeId) {
    // Slice 23: a product picture is public once the product is on sale.
    const product = await prisma.product.findUnique({ where: { id: media.scopeId }, select: { status: true } })
    return product?.status === 'PUBLISHED'
  }
  if (media.purpose === 'shop-product-file' && media.scopeId) {
    // Slice 23: the download is private. Readable by an admin (reviewing a
    // listing), its seller, or a buyer with a PAID, unrefunded order line for
    // this product -- the order is theirs, or was bought for them.
    if (!viewer) return false
    if (viewer.role === 'ADMIN' || viewer.role === 'SUPER_ADMIN') return true
    const product = await prisma.product.findUnique({ where: { id: media.scopeId }, select: { sellerUserId: true, digitalMediaId: true } })
    if (!product || product.digitalMediaId !== media.id) return false
    if (product.sellerUserId === viewer.userId) return true
    const bought = await prisma.orderItem.count({
      where: { productId: media.scopeId, refundedAt: null, order: { userId: viewer.userId, paymentStatus: 'PAID' } },
    })
    return bought > 0
  }
  if (media.purpose.startsWith('coach-credential-') && media.scopeId) {
    // Credential proof (scopeId = profileId) is public once the profile is
    // published; otherwise only its owner (handled above).
    const profile = await prisma.coachProfile.findUnique({
      where: { id: media.scopeId },
      select: { isPublished: true },
    })
    return profile?.isPublished === true
  }
  if (media.purpose === 'coach-profile-image' && media.scopeId) {
    // A storefront photo or cover (scopeId = profileId): public once the
    // storefront is published, like the storefront itself; otherwise only its
    // owner (handled above).
    const profile = await prisma.coachProfile.findUnique({
      where: { id: media.scopeId },
      select: { isPublished: true },
    })
    return profile?.isPublished === true
  }
  if (media.purpose.startsWith('community-')) {
    // Community media is public to any signed-in platform member -- there is
    // no separate audience gate beyond being signed in (signed-out gets 404
    // via the null viewer here).
    return viewer !== null
  }
  if (media.purpose === 'blog-ai-image') {
    // AI blog images land in published (public) posts, which are readable
    // signed-out, so the image must be too. Ids are unguessable UUIDs, the
    // imagery is AI-generated and carries no PHI. Only READY rows get here.
    return true
  }
  if (media.purpose === 'coach-forum-logo') {
    // Low-sensitivity branding shown on the (sign-in-gated) forum page; the
    // owner is handled above. Readable by any signed-in user; unguessable UUID id.
    return viewer !== null
  }
  if (media.purpose === 'testimonial-video') {
    // Public only once a testimonial referencing it is approved/published; the
    // owner is handled above. Only READY rows get here.
    const [t, c] = await Promise.all([
      prisma.testimonial.findFirst({ where: { videoMediaId: media.id, status: 'APPROVED' }, select: { id: true } }),
      prisma.coachTestimonial.findFirst({ where: { videoMediaId: media.id, isPublished: true }, select: { id: true } }),
    ])
    return Boolean(t || c)
  }
  if (media.purpose === 'prayer-recording') {
    // Member-only (circle leader + members) and only within 7 days of the
    // recording finishing; the owner short-circuit above is the egress owner.
    const session = await prisma.prayerCircleSession.findFirst({
      where: { recordingMediaId: media.id },
      select: { recordedAt: true, circleId: true, circle: { select: { leaderUserId: true } } },
    })
    if (!session?.recordedAt) return false
    if (Date.now() >= session.recordedAt.getTime() + 7 * 24 * 60 * 60 * 1000) return false // 7-day window
    if (!viewer) return false
    if (session.circle.leaderUserId === viewer.userId) return true
    const member = await prisma.prayerCircleMembership.findUnique({
      where: { circleId_userId: { circleId: session.circleId, userId: viewer.userId } },
      select: { id: true },
    })
    return Boolean(member)
  }
  if (media.purpose.startsWith('chat-') && media.scopeId) {
    // Chat media (scopeId = Conversation id) is readable by that
    // conversation's participants only; the owner is handled above.
    if (!viewer) return false
    const participant = await prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: media.scopeId, userId: viewer.userId } },
      select: { id: true },
    })
    return participant !== null
  }
  return false
}

export async function signedReadUrl(
  viewer: CourseActor | null,
  mediaId: string,
  store: ObjectStore = objectStore()
): Promise<string> {
  if (!UUID_RE.test(mediaId)) throw new MediaError(404, 'File not found.')
  const media = await prisma.mediaObject.findUnique({ where: { id: mediaId } })
  if (!media || !(await canReadMedia(viewer, media))) throw new MediaError(404, 'File not found.')
  return store.presignGet({ key: media.key })
}

/** Uploads that were started but never completed are removed after this long. */
export const PENDING_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000

export async function purgeStalePendingUploads(store: ObjectStore = objectStore(), now = Date.now()) {
  const stale = await prisma.mediaObject.findMany({
    where: { status: { in: ['PENDING', 'REJECTED'] }, createdAt: { lt: new Date(now - PENDING_UPLOAD_TTL_MS) } },
    select: { id: true, key: true },
    take: 500,
  })
  let removed = 0
  for (const m of stale) {
    try {
      await store.delete(m.key)
      await prisma.mediaObject.delete({ where: { id: m.id } })
      removed += 1
    } catch {
      // Left for the next run; counts only are reported.
    }
  }
  return { examined: stale.length, removed }
}

/** Prayer-circle recordings are deleted this long after they finish. */
export const PRAYER_RECORDING_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

/**
 * Delete prayer-circle recordings 30 days after recordedAt: the object (best
 * effort), the MediaObject row, and the session's pointers. Counts only.
 */
export async function purgePrayerRecordings(store: ObjectStore = objectStore(), now = Date.now()) {
  const sessions = await prisma.prayerCircleSession.findMany({
    where: { recordingMediaId: { not: null }, recordedAt: { lt: new Date(now - PRAYER_RECORDING_RETENTION_MS) } },
    select: { id: true, recordingMediaId: true },
    take: 500,
  })
  let removed = 0
  for (const s of sessions) {
    try {
      if (s.recordingMediaId) {
        const media = await prisma.mediaObject.findUnique({ where: { id: s.recordingMediaId }, select: { id: true, key: true } })
        if (media) {
          await store.delete(media.key).catch(() => undefined)
          await prisma.mediaObject.delete({ where: { id: media.id } })
        }
      }
      await prisma.prayerCircleSession.update({
        where: { id: s.id },
        data: { recordingMediaId: null, egressId: null, recordedAt: null },
      })
      removed += 1
    } catch {
      // Left for the next run; counts only are reported.
    }
  }
  return { examined: sessions.length, removed }
}

/**
 * Remove every file uploaded for a course, after the course itself has been
 * deleted. Storage deletes are best effort (a failure leaves the object for
 * the stale-upload sweep to retry); index rows are always removed so nothing
 * can reference them again.
 */
export async function purgeCourseMedia(courseId: string, store: ObjectStore = objectStore()) {
  const courseObjects = await prisma.mediaObject.findMany({
    where: { scopeId: courseId.toLowerCase(), purpose: { startsWith: 'course-' } },
    select: { id: true, key: true, captionsMediaId: true },
  })
  // A course video's caption track is stored under its uploader, not the
  // course, so it is collected here explicitly or it would outlive the video.
  const captionIds = courseObjects.map((o) => o.captionsMediaId).filter((id): id is string => Boolean(id))
  const captions = captionIds.length
    ? await prisma.mediaObject.findMany({ where: { id: { in: captionIds }, purpose: 'video-captions' }, select: { id: true, key: true } })
    : []
  const objects = [...courseObjects, ...captions]
  for (const o of objects) {
    await store.delete(o.key).catch(() => undefined)
  }
  await prisma.mediaObject.deleteMany({ where: { id: { in: objects.map((o) => o.id) } } })
  return { removed: objects.length }
}
