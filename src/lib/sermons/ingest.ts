/**
 * Creating a sermon.
 *
 * The attestation is a precondition, not a warning. Nothing is written and no
 * object is uploaded until the rights confirmation validates, because a sermon
 * row without an attestation is exactly the record MyVow would be unable to
 * defend if a rights holder ever asked who authorised the upload.
 */
import { PrismaClient } from '@prisma/client'
import type { SermonSourceType } from '@prisma/client'
import { validateSermonAttestation, SERMON_TERMS_VERSION } from '@/lib/sermons/attestation'
import { objectKeyFor, type BlobPort } from '@/lib/storage/blob'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const prisma = new PrismaClient()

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

  // The sermon and its attestation are created together. A sermon that existed
  // without one -- because a second insert failed -- would be undefendable.
  const sermonId = await prisma.$transaction(async (tx) => {
    const sermon = await tx.sermon.create({
      data: {
        churchId: input.churchId,
        title: input.title,
        preacher: input.preacher ?? null,
        preachedOn: input.preachedOn ?? null,
        sourceType: input.sourceType,
        mimeType: input.audio?.mimeType ?? null,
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

    await tx.sermonAttestation.create({
      data: {
        sermonId: sermon.id,
        attestedByUserId: input.attestedByUserId,
        termsText: input.attestation.termsText,
        termsHash: input.attestation.termsHash,
        termsVersion: SERMON_TERMS_VERSION,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      },
    })

    return sermon.id
  })

  if (input.sourceType === 'AUDIO' && input.audio) {
    const key = objectKeyFor({
      churchId: input.churchId,
      sermonId,
      filename: input.audio.filename,
    })
    // Upload before queueing: a job pointing at an object that was never
    // stored would burn all three attempts discovering that.
    await input.blob.putObject(key, input.audio.buffer, input.audio.mimeType)
    await prisma.sermon.update({ where: { id: sermonId }, data: { storageKey: key } })
  }

  await prisma.sermonJob.create({
    data: { sermonId, kind: input.sourceType === 'AUDIO' ? 'TRANSCRIBE' : 'EMBED' },
  })

  return { sermonId }
}
