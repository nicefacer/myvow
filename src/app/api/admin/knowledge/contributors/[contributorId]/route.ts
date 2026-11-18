import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { setContributorStatus } from '@/lib/knowledge/review'
import { requireStaff, notFound, serverError } from '@/lib/knowledge/http'

/**
 * Verifying, suspending or refusing a contributor.
 *
 * GET is what a reviewer reads before deciding: who registered, what they say
 * they hold, and what they have contributed so far. Not their material's text
 * -- that is read on the item, not on the account.
 *
 * POST sets the status. Verification is what unlocks submission, so it is a
 * deliberate act. Suspension keeps everything the contributor has and stops
 * their material being served (searchKnowledge requires a VERIFIED
 * contributor), which is what a rights dispute needs: stop serving without
 * destroying. Every status but VERIFIED requires a note, because the
 * contributor is shown it.
 */
const bodySchema = z.object({
  status: z.enum(['VERIFIED', 'SUSPENDED', 'PENDING', 'WITHDRAWN']),
  note: z.string().trim().max(1000).optional(),
})

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ contributorId: string }> }
) {
  const { contributorId } = await params
  const auth = await requireStaff()
  if ('error' in auth) return auth.error

  try {
    const contributor = await prisma.knowledgeContributor.findUnique({
      where: { id: contributorId },
      select: {
        id: true,
        displayName: true,
        legalName: true,
        kind: true,
        status: true,
        statusNote: true,
        website: true,
        contactEmail: true,
        city: true,
        region: true,
        country: true,
        holdingsDescription: true,
        defaultAttributionText: true,
        privacyNoticeVersion: true,
        createdAt: true,
        verifiedAt: true,
        denomination: { select: { name: true, slug: true } },
        _count: { select: { resources: true, memberships: true } },
      },
    })
    if (!contributor) return notFound()

    const byStatus = await prisma.knowledgeResource.groupBy({
      by: ['status'],
      where: { contributorId },
      _count: { _all: true },
    })

    return NextResponse.json({
      contributor,
      resourcesByStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
    })
  } catch (err) {
    return serverError('contributor read', err)
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ contributorId: string }> }
) {
  const { contributorId } = await params
  const auth = await requireStaff()
  if ('error' in auth) return auth.error

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Unknown status.' }, { status: 400 })
  }

  try {
    const ok = await setContributorStatus({
      contributorId,
      status: parsed.data.status,
      staffUserId: auth.staffUserId,
      note: parsed.data.note ?? null,
    })
    if (!ok) {
      return NextResponse.json(
        {
          error:
            parsed.data.status === 'VERIFIED'
              ? 'Not found'
              : 'Write a note. The contributor is shown it.',
        },
        { status: parsed.data.status === 'VERIFIED' ? 404 : 400 }
      )
    }
    return NextResponse.json({ status: parsed.data.status })
  } catch (err) {
    return serverError('contributor status', err)
  }
}
