import { randomUUID } from 'crypto'
import { EgressClient, EgressStatus, EncodedFileOutput, EncodedFileType, S3Upload } from 'livekit-server-sdk'
import { isLiveKitConfigured } from '@/lib/livekit/livekit'
import { prisma } from '@/lib/prisma'
import { mediaKey } from '@/lib/storage/media-policy'
import {
  objectStore,
  objectStoreConfigFromEnv,
  objectStoreConfigured,
  type ObjectStore,
} from '@/lib/storage/object-store'
import { createCoachTestimonial } from '@/lib/testimonials/coach-testimonials'

/**
 * LiveKit egress (Slice 18c) records a live testimonial straight into the
 * app's object-store bucket. Recording is graceful-disabled: it needs BOTH
 * LiveKit and the object store, and when either is missing the live session
 * simply runs unrecorded.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function isEgressConfigured(): boolean {
  return isLiveKitConfigured() && objectStoreConfigured()
}

/**
 * The egress S3 destination, built from the object-store env. S3Upload names
 * its credentials accessKey/secret (not accessKeyId/secretAccessKey). Throws
 * ObjectStoreNotConfiguredError when the object store is not configured, so
 * callers must gate on isEgressConfigured().
 */
export function egressS3Upload(): S3Upload {
  const cfg = objectStoreConfigFromEnv()
  return new S3Upload({
    accessKey: cfg.accessKeyId,
    secret: cfg.secretAccessKey,
    bucket: cfg.bucket,
    region: cfg.region,
    endpoint: cfg.endpoint ?? '',
    forcePathStyle: cfg.forcePathStyle,
  })
}

export function egressClient(): EgressClient {
  return new EgressClient(process.env.LIVEKIT_URL!, process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!)
}

/** The session fields the egress functions need (a TestimonialLiveSession row). */
export type EgressSession = {
  id: string
  hostUserId: string
  coachProfileId?: string | null
  egressId?: string | null
  recordingMediaId?: string | null
}

/**
 * Start recording the live room into the object store. Creates a PENDING
 * testimonial-video MediaObject owned by the host first (its key is the egress
 * output path), then starts a room-composite MP4 egress and records the egress
 * id + media id on the session. Callers gate on isEgressConfigured() and treat
 * a throw as "run unrecorded".
 */
export async function startSessionRecording(session: EgressSession): Promise<void> {
  const id = randomUUID()
  const key = mediaKey({ purpose: 'testimonial-video', scopeId: session.hostUserId, objectId: id, extension: 'mp4' })
  await prisma.mediaObject.create({
    data: {
      id,
      ownerUserId: session.hostUserId,
      scopeId: session.hostUserId.toLowerCase(),
      purpose: 'testimonial-video',
      status: 'PENDING',
      contentType: 'video/mp4',
      sizeBytes: 0,
      originalName: 'live-testimonial.mp4',
      key,
    },
  })
  const output = new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: key,
    output: { case: 's3', value: egressS3Upload() },
  })
  const info = await egressClient().startRoomCompositeEgress(`testimonial-${session.id}`, output)
  await prisma.testimonialLiveSession.update({
    where: { id: session.id },
    data: { egressId: info.egressId, recordingMediaId: id },
  })
}

export async function stopSessionRecording(session: Pick<EgressSession, 'egressId'>): Promise<void> {
  if (!session.egressId) return
  await egressClient().stopEgress(session.egressId)
}

/**
 * Egress finished: flip the recording to READY and queue it as an unpublished
 * testimonial for review. Idempotent -- LiveKit webhooks are at-least-once, so
 * the PENDING->READY flip is an atomic claim and a testimonial is only created
 * when none already references the recording.
 */
export async function finalizeRecording(
  info: { egressId: string; status: EgressStatus },
  store?: Pick<ObjectStore, 'head'>
): Promise<void> {
  if (info.status !== EgressStatus.EGRESS_COMPLETE) return
  const session = await prisma.testimonialLiveSession.findFirst({ where: { egressId: info.egressId } })
  if (!session || !session.recordingMediaId) return
  const mediaId = session.recordingMediaId

  const media = await prisma.mediaObject.findUnique({ where: { id: mediaId } })
  if (!media) return

  let sizeBytes = 0
  try {
    const head = await (store ?? objectStore()).head(media.key)
    if (head) sizeBytes = head.contentLength
  } catch {
    // Best-effort: the size is informational; the recording is still usable.
  }
  await prisma.mediaObject.updateMany({
    where: { id: mediaId, status: 'PENDING' },
    data: { status: 'READY', sizeBytes },
  })

  const [existingPlatform, existingCoach] = await Promise.all([
    prisma.testimonial.count({ where: { videoMediaId: mediaId } }),
    prisma.coachTestimonial.count({ where: { videoMediaId: mediaId } }),
  ])
  if (existingPlatform + existingCoach > 0) return

  const host = await prisma.user.findUnique({ where: { id: session.hostUserId }, select: { displayName: true } })
  const name = host?.displayName?.trim() || 'A MyVow member'
  if (session.coachProfileId) {
    await createCoachTestimonial({
      profileId: session.coachProfileId,
      body: '',
      authorLabel: name,
      videoMediaId: mediaId,
      isPublished: false,
    })
  } else {
    await prisma.testimonial.create({
      data: {
        userId: session.hostUserId,
        authorDisplayName: name.slice(0, 120),
        body: '',
        videoMediaId: mediaId,
        status: 'PENDING',
      },
    })
  }
}
