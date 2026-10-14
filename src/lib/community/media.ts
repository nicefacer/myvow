/**
 * Guard for attaching a MediaObject to a community post.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma, PrismaClient } from '@prisma/client'

type Tx = Prisma.TransactionClient | PrismaClient

/** A MediaObject attached to a community post must be the caller's own, READY,
 * a community image/video, and uploaded for that room. Returns its kind. */
export async function assertCommunityMedia(tx: Tx, roomId: string, userId: string, mediaId: string): Promise<'IMAGE' | 'VIDEO'> {
  const media = await tx.mediaObject.findUnique({
    where: { id: mediaId },
    select: { ownerUserId: true, purpose: true, scopeId: true, status: true },
  })
  if (!media || media.ownerUserId !== userId || media.status !== 'READY' || media.scopeId !== roomId.toLowerCase()) {
    const err = new Error('Attachment not found.') as Error & { status?: number }
    err.status = 404
    throw err
  }
  if (media.purpose === 'community-image') return 'IMAGE'
  if (media.purpose === 'community-video') return 'VIDEO'
  const err = new Error('Attachment not found.') as Error & { status?: number }
  err.status = 404
  throw err
}
