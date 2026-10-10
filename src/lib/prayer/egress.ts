import { randomUUID } from 'crypto'
import { EgressStatus, EncodedFileOutput, EncodedFileType, RoomServiceClient } from 'livekit-server-sdk'
import { egressS3Upload, egressClient } from '@/lib/livekit/egress'
import { prisma } from '@/lib/prisma'
import { mediaKey } from '@/lib/storage/media-policy'
import { objectStore, type ObjectStore } from '@/lib/storage/object-store'

/**
 * Prayer-circle recording (Slice 16b). Mirrors the Slice 18c testimonial
 * egress: LiveKit egress records the live room straight into the app's object
 * store. The shared helpers live in '@/lib/livekit/egress'. The recording is a
 * MediaObject owned by the circle's LEADER (deterministic, never "whoever
 * started it"), scoped to the circle; reads are gated by canReadMedia
 * (members, 7 days after recordedAt) and purged at 30 days.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** The session fields the egress functions need (a PrayerCircleSession row). */
export type PrayerEgressSession = {
  id: string
  circleId: string
  egressId?: string | null
  recordingMediaId?: string | null
}

/**
 * Start recording the live prayer room. Creates a PENDING prayer-recording
 * MediaObject owned by the circle leader (its key is the egress output path),
 * creates the LiveKit room (idempotent; egress needs an existing room and this
 * runs when the session goes LIVE, before anyone has joined), then starts a
 * room-composite MP4 egress and records the egress id + media id on the
 * session. Callers gate on isEgressConfigured() and treat a throw as "run
 * unrecorded".
 */
export async function startPrayerRecording(session: PrayerEgressSession): Promise<void> {
  const circle = await prisma.prayerCircle.findUnique({
    where: { id: session.circleId },
    select: { leaderUserId: true },
  })
  if (!circle?.leaderUserId) throw new Error('Prayer circle has no leader to own the recording.')

  const id = randomUUID()
  const key = mediaKey({ purpose: 'prayer-recording', scopeId: session.circleId.toLowerCase(), objectId: id, extension: 'mp4' })
  await prisma.mediaObject.create({
    data: {
      id,
      ownerUserId: circle.leaderUserId,
      scopeId: session.circleId.toLowerCase(),
      purpose: 'prayer-recording',
      status: 'PENDING',
      contentType: 'video/mp4',
      sizeBytes: 0,
      originalName: 'prayer-circle-session.mp4',
      key,
    },
  })
  const output = new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: key,
    output: { case: 's3', value: egressS3Upload() },
  })
  const roomName = `prayer-${session.id}`
  try {
    await new RoomServiceClient(
      process.env.LIVEKIT_URL!,
      process.env.LIVEKIT_API_KEY!,
      process.env.LIVEKIT_API_SECRET!
    ).createRoom({ name: roomName })
  } catch (e) {
    // createRoom on an existing room is harmless; if it reports "already
    // exists" (or any transient error) carry on and let egress decide. Logged
    // (message only, no secrets) so a real misconfig is diagnosable.
    console.warn('[prayer-egress] createRoom failed', e instanceof Error ? e.message : e)
  }
  const info = await egressClient().startRoomCompositeEgress(roomName, output)
  await prisma.prayerCircleSession.update({
    where: { id: session.id },
    data: { egressId: info.egressId, recordingMediaId: id },
  })
}

export async function stopPrayerRecording(session: Pick<PrayerEgressSession, 'egressId'>): Promise<void> {
  if (!session.egressId) return
  await egressClient().stopEgress(session.egressId)
}

/**
 * Egress finished: flip the recording to READY and stamp recordedAt on the
 * session, in ONE transaction. The PENDING->READY updateMany is the atomic
 * claim, so duplicate or concurrent webhooks (LiveKit delivers at-least-once)
 * stamp recordedAt exactly once. No testimonial is created. Errors propagate
 * so the webhook answers non-2xx and LiveKit retries. If the file cannot be
 * confirmed (no size from the webhook and no object at head()), nothing is
 * flipped so a later retry can finish.
 */
export async function finalizePrayerRecording(
  info: { egressId: string; status: EgressStatus; fileResults?: { size?: bigint | number }[] },
  store?: Pick<ObjectStore, 'head'>
): Promise<void> {
  if (info.status !== EgressStatus.EGRESS_COMPLETE) return
  const session = await prisma.prayerCircleSession.findFirst({ where: { egressId: info.egressId } })
  if (!session || !session.recordingMediaId) return
  const mediaId = session.recordingMediaId

  const media = await prisma.mediaObject.findUnique({ where: { id: mediaId } })
  if (!media) return
  if (media.status !== 'PENDING') return // already finalized (cheap early-out; the claim below is authoritative)

  // Prefer the size LiveKit reports; fall back to the stored object's size.
  let sizeBytes = Number(info.fileResults?.[0]?.size ?? 0)
  if (!(sizeBytes > 0)) {
    sizeBytes = 0
    try {
      const head = await (store ?? objectStore()).head(media.key)
      if (head) sizeBytes = head.contentLength
    } catch {
      // Treated the same as a missing object below.
    }
  }
  // No evidence the file exists: leave PENDING (retry later).
  if (!(sizeBytes > 0)) return

  await prisma.$transaction(async (tx) => {
    const { count } = await tx.mediaObject.updateMany({
      where: { id: mediaId, status: 'PENDING' },
      data: { status: 'READY', sizeBytes },
    })
    if (count === 0) return // another finalize already claimed it
    await tx.prayerCircleSession.update({ where: { id: session.id }, data: { recordedAt: new Date() } })
  })
}
