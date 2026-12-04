/**
 * Removing a sermon on request.
 *
 * This deletes the derivatives, not just the sermon. Hiding the row while the
 * transcript, chunks and embeddings remain would leave the copyrighted
 * expression sitting in the database and still reachable by search -- the
 * removal MyVow promised in the attestation terms would not actually have
 * happened, and saying otherwise to a rights holder would be false.
 *
 * What survives is a tombstone: which sermon, whose church, when, why, and who
 * asked. That is the record that proves compliance later. The content is the
 * part that has to go.
 *
 * Deliberately tolerant of a missing blob object. An object already gone --
 * deleted by hand, or a takedown retried after a partial failure -- must not
 * block the rest of the purge.
 *
 * A published sermon is withdrawn from the comparison corpus here too. That
 * corpus does not hold a copy of the transcript -- a sermon-backed
 * TheologicalSource points at document_chunks rather than duplicating them,
 * exactly so there is no second copy for this function to miss -- but the
 * source row itself has to stop being a READY source, or a church's own source
 * list goes on listing a sermon that no longer exists.
 */
import { prisma } from '@/lib/prisma'
import { keyBelongsTo, type BlobPort } from '@/lib/storage/blob'
import { withdrawSourcesForSermon } from '@/lib/theology/sources'


export async function takedownSermon(input: {
  sermonId: string
  reason: string
  requester: string
  blob: BlobPort
}): Promise<void> {
  const sermon = await prisma.knowledgeDocument.findUnique({
    where: { id: input.sermonId },
    select: { id: true, churchId: true, storageKey: true, status: true },
  })
  if (!sermon) throw new Error(`Unknown sermon ${input.sermonId}`)

  // Status first, so the sermon stops being searchable immediately rather than
  // after the purge finishes.
  await prisma.knowledgeDocument.update({
    where: { id: sermon.id },
    data: {
      status: 'TAKEN_DOWN',
      takedownAt: new Date(),
      takedownReason: input.reason.slice(0, 500),
      takedownRequester: input.requester.slice(0, 200),
    },
  })

  // Withdrawn from the comparison corpus at the same moment, for the same
  // reason the status change comes first: a taken-down sermon must stop being
  // reachable before the purge rather than after it. Retrieval already refuses
  // a sermon that is not READY, so this closes the source list rather than a
  // leak -- but a source list that lies is how the next leak gets written.
  await withdrawSourcesForSermon({
    sermonId: sermon.id,
    reason: `Underlying sermon taken down: ${input.reason}`.slice(0, 500),
  })

  // Outstanding work is pointless now and would recreate what is being removed.
  await prisma.sermonJob.updateMany({
    where: { sermonId: sermon.id, status: { in: ['QUEUED', 'RUNNING'] } },
    data: { status: 'FAILED', lastError: 'Cancelled: sermon taken down.' },
  })

  await prisma.documentChunk.deleteMany({ where: { documentId: sermon.id } })

  await prisma.knowledgeDocument.update({
    where: { id: sermon.id },
    data: { encryptedTranscript: null, keyVersion: null },
  })

  if (sermon.storageKey && !keyBelongsTo(sermon.storageKey, { churchId: sermon.churchId, sermonId: sermon.id })) {
    // The one storage credential reaches every church's objects. A key naming
    // someone else's sermon is never deleted on this one's behalf; it is left
    // for a person to look at.
    console.error('[takedown] storage key does not belong to this sermon; object left in place', sermon.id)
  } else if (sermon.storageKey) {
    try {
      await input.blob.deleteObject(sermon.storageKey)
    } catch (err) {
      // Logged, not thrown. The transcript and index -- the searchable
      // derivatives -- are already gone; an orphaned object is a smaller
      // problem than a takedown that half-completed and reported failure.
      console.error(
        '[takedown] blob delete failed',
        sermon.storageKey,
        err instanceof Error ? err.message : 'unknown error'
      )
    }
  }
}

/**
 * Records a strike against a church.
 *
 * 17 U.S.C. 512(i) conditions every safe harbour on a repeat-infringer policy
 * that is actually implemented, not merely published. A counter nobody
 * increments is not an implemented policy, so the takedown path increments it
 * rather than leaving it to a manual process.
 */
export async function recordInfringementStrike(churchId: string): Promise<number> {
  const church = await prisma.church.update({
    where: { id: churchId },
    data: { strikeCount: { increment: 1 } },
    select: { strikeCount: true },
  })
  return church.strikeCount
}
