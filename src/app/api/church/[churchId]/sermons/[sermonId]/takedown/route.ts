import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import { takedownSermon, recordInfringementStrike } from '@/lib/sermons/takedown'
import { azureBlob } from '@/lib/storage/blob'

const bodySchema = z.object({
  reason: z.string().min(1).max(500),
  requester: z.string().min(1).max(200),
  /**
   * Whether this removal is a rights-holder complaint rather than the church
   * tidying its own library. Only the former counts toward the repeat
   * infringer policy -- counting ordinary housekeeping would make the strike
   * count meaningless.
   */
  isInfringementClaim: z.boolean().default(false),
})

/**
 * Removes a sermon.
 *
 * Purges the transcript, the chunks, the embeddings and the stored object,
 * keeping a tombstone. That is what the attestation terms promise a rights
 * holder, and hiding the row while the searchable derivatives remained would
 * not be the removal that was promised.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ churchId: string; sermonId: string }> }
) {
  const { churchId, sermonId } = await params

  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'A reason and a requester are required.' },
      { status: 400 }
    )
  }

  // The sermon must belong to THIS church. Without this check an admin of one
  // church could delete another's sermon by guessing an id.
  const sermon = await prisma.knowledgeDocument.findFirst({
    where: { id: sermonId, churchId },
    select: { id: true, status: true },
  })
  if (!sermon) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (sermon.status === 'TAKEN_DOWN') {
    // Idempotent: a rights holder chasing a removal must never see an error
    // that reads as a refusal.
    return NextResponse.json({ status: 'TAKEN_DOWN', alreadyRemoved: true })
  }

  await takedownSermon({
    sermonId,
    reason: parsed.data.reason,
    requester: parsed.data.requester,
    blob: azureBlob,
  })

  let strikeCount: number | undefined
  if (parsed.data.isInfringementClaim) {
    strikeCount = await recordInfringementStrike(churchId)
  }

  return NextResponse.json({ status: 'TAKEN_DOWN', alreadyRemoved: false, strikeCount })
}
