/**
 * Guard for attaching a MediaObject to a chat message.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma, PrismaClient } from '@prisma/client'

type Tx = Prisma.TransactionClient | PrismaClient

function notFound(): Error & { status?: number } {
  const err = new Error('Attachment not found.') as Error & { status?: number }
  err.status = 404
  return err
}

/** A MediaObject attached to a chat message must be the caller's own, READY, a
 * chat image/video/audio, and uploaded for that conversation. Returns its kind
 * (voice messages use chat-audio, so they resolve to 'AUDIO'). */
export async function assertChatMedia(
  tx: Tx,
  conversationId: string,
  userId: string,
  mediaId: string
): Promise<'IMAGE' | 'VIDEO' | 'AUDIO'> {
  const media = await tx.mediaObject.findUnique({
    where: { id: mediaId },
    select: { ownerUserId: true, purpose: true, scopeId: true, status: true },
  })
  if (!media || media.ownerUserId !== userId || media.status !== 'READY' || media.scopeId !== conversationId.toLowerCase()) {
    throw notFound()
  }
  if (media.purpose === 'chat-image') return 'IMAGE'
  if (media.purpose === 'chat-video') return 'VIDEO'
  if (media.purpose === 'chat-audio') return 'AUDIO'
  throw notFound()
}
