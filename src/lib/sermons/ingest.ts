/**
 * Creating a sermon.
 *
 * The attestation is a precondition, not a warning. Nothing is written and no
 * object is uploaded until the rights confirmation validates, because a sermon
 * row without an attestation is exactly the record MyVow would be unable to
 * defend if a rights holder ever asked who authorised the upload.
 */
import { prisma } from '@/lib/prisma'
import { ownerForChurch } from '@/lib/knowledge/owner'
import { initialReviewStatus } from '@/lib/knowledge/submission-review'
import type { SermonSourceType } from '@prisma/client'
import { validateSermonAttestation, SERMON_TERMS_VERSION } from '@/lib/sermons/attestation'
import { objectKeyFor, type BlobPort } from '@/lib/storage/blob'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { randomUUID } from 'crypto'
import { validateAudioUpload } from '@/lib/sermons/audio-upload'
import { audioPipeline } from '@/lib/sermons/pipeline-mode'

export interface CreateSermonInput {
  churchId: string
  attestedByUserId: string
  title: string
  preacher?: string | null
  preachedOn?: Date | null
  sourceType: SermonSourceType
  /** For TEXT sermons. */
  transcript?: string | null
  /** For AUDIO sermons. */
  audio?: { buffer: Buffer; filename: string; mimeType: string } | null
  attestation: { termsText: string; termsHash: string; acknowledged: boolean }
  ipAddress: string | null
  userAgent: string | null
  blob: BlobPort
}

export async function createSermon(input: CreateSermonInput): Promise<{ sermonId: string }> {
  // First, before anything is written or uploaded.
  const verdict = validateSermonAttestation(input.attestation)
  if (verdict.status === 'REJECTED') {
    throw new Error(`Rights confirmation rejected: ${verdict.reason}`)
  }

  if (input.sourceType === 'TEXT' && !input.transcript?.trim()) {
    throw new Error('A text sermon needs a transcript.')
  }
  if (input.sourceType === 'AUDIO' && !input.audio) {
    throw new Error('An audio sermon needs a file.')
  }

  // Checked here as well as in the route: this is what every caller goes
  // through, and the Azure pipeline trusts whatever lands in storage.
  let audio: { buffer: Buffer; contentType: string; filename: string } | null = null
  if (input.sourceType === 'AUDIO' && input.audio) {
    const verdict = validateAudioUpload({
      buffer: input.audio.buffer,
      declaredType: input.audio.mimeType,
      filename: input.audio.filename,
    })
    if (!verdict.ok) throw new AudioRejectedError(verdict.status, verdict.error)
    audio = { buffer: input.audio.buffer, contentType: verdict.contentType, filename: verdict.filename }
  }

  // Read before anything is written, so a misconfigured value fails the upload
  // rather than leaving a sermon no pipeline owns.
  const pipeline = audioPipeline()

  // The id is chosen here so the storage key can be written with the row. The
  // upload triggers the Azure pipeline immediately, and the webhook checks the
  // key against the row; a key written only after the upload would race it.
  const newId = randomUUID()
  const storageKey = audio
    ? objectKeyFor({ churchId: input.churchId, sermonId: newId, filename: audio.filename })
    : null

  // The sermon and its attestation are created together. A sermon that existed
  // without one -- because a second insert failed -- would be undefendable.
  // The library this sermon joins. Resolved before the transaction so a church
  // with no owner row fails here, with a message naming the church, rather
  // than as a foreign-key violation inside it.
  const ownerId = await ownerForChurch(input.churchId)

  // A church uploading its own preaching is approved on arrival; see
  // initialReviewStatus for why, and for why that changes nothing about who
  // carries a copyright claim. This path only ever serves churches, so the
  // kind is read from the owner rather than assumed: if a non-church library
  // ever reaches createSermon, it queues rather than slipping through a
  // constant written here.
  const ownerKind = (
    await prisma.knowledgeOwner.findUniqueOrThrow({
      where: { id: ownerId },
      select: { kind: true },
    })
  ).kind
  const reviewStatus = initialReviewStatus(ownerKind)

  const sermonId = await prisma.$transaction(async (tx) => {
    const sermon = await tx.knowledgeDocument.create({
      data: {
        id: newId,
        churchId: input.churchId,
        ownerId,
        title: input.title,
        // The upload form speaks of a preacher and a date preached, which is
        // what a church is filling in. The columns are author and publishedOn
        // because the same row holds a book one day.
        author: input.preacher ?? null,
        publishedOn: input.preachedOn ?? null,
        sourceType: input.sourceType,
        reviewStatus,
        mimeType: audio?.contentType ?? null,
        storageKey,
        status: 'PENDING',
        ...(input.sourceType === 'TEXT' && input.transcript
          ? {
              encryptedTranscript: encryptToBytes(input.transcript),
              keyVersion: PHI_KEY_VERSION,
            }
          : {}),
      },
      select: { id: true },
    })

    await tx.documentRightsGrant.create({
      data: {
        documentId: sermon.id,
        grantedByUserId: input.attestedByUserId,
        termsText: input.attestation.termsText,
        termsSha256: input.attestation.termsHash,
        termsVersion: SERMON_TERMS_VERSION,
        agreedIp: input.ipAddress,
        agreedUserAgent: input.userAgent,
        // The sermon upload form's terms describe indexing and quoting, which
        // is what the church is agreeing to. A grant that did not permit AI
        // processing would be stored and never indexed; this path has no way
        // to express that yet, so it says plainly what these terms grant.
        aiProcessingPermitted: true,
      },
    })

    return sermon.id
  })

  if (audio && storageKey) {
    // Upload before queueing: a job pointing at an object that was never
    // stored would burn all three attempts discovering that.
    try {
      await input.blob.putObject(storageKey, audio.buffer, audio.contentType)
    } catch (err) {
      // Visibly failed rather than pending forever with no object and no job.
      await prisma.knowledgeDocument.update({
        where: { id: sermonId },
        data: { status: 'FAILED', lastError: 'The audio could not be stored. Upload it again.' },
      })
      throw err
    }
    // The Azure Function was triggered by the upload and owns the rest.
    if (pipeline === 'azure-functions') return { sermonId }
  }

  await prisma.sermonJob.create({
    data: { sermonId, kind: input.sourceType === 'AUDIO' ? 'TRANSCRIBE' : 'EMBED' },
  })

  return { sermonId }
}

/** An upload refused for what the file is, with the HTTP status to return. */
export class AudioRejectedError extends Error {
  readonly status: 400 | 413 | 415
  constructor(status: 400 | 413 | 415, message: string) {
    super(message)
    this.name = 'AudioRejectedError'
    this.status = status
  }
}
