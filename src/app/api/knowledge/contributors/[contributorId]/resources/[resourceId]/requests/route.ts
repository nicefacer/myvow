import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { openRequest } from '@/lib/knowledge/requests'
import { requireActor, serverError } from '@/lib/knowledge/http'

/**
 * Corrections, attribution changes and withdrawals, from the contributor.
 *
 * GET lists what this item has open and what was done about it, so the page
 * can say "you asked for this on the 3rd and here is the answer" rather than
 * leaving the contributor to remember.
 *
 * POST opens one. A withdrawal is not a request to be weighed -- resolving one
 * withdraws the material, and src/lib/knowledge/requests.ts provides no other
 * way to resolve it -- but it is still raised here rather than acted on
 * immediately, for one reason: deletion is irreversible and a misclick should
 * not be. What makes the promise real is that staff cannot refuse it, not that
 * it happens within the second.
 */

const bodySchema = z.object({
  kind: z.enum(['CORRECTION', 'ATTRIBUTION_CHANGE', 'WITHDRAWAL']),
  body: z.string().trim().min(1).max(4000),
})

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ contributorId: string; resourceId: string }> }
) {
  const { contributorId, resourceId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error

  try {
    const requests = await prisma.resourceRequest.findMany({
      where: { resourceId, contributorId },
      orderBy: { requestedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        kind: true,
        status: true,
        body: true,
        requestedAt: true,
        acknowledgedAt: true,
        resolvedAt: true,
        resolution: true,
      },
    })
    return NextResponse.json({ requests })
  } catch (err) {
    return serverError('request list', err)
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ contributorId: string; resourceId: string }> }
) {
  const { contributorId, resourceId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Tell us what needs to change.' }, { status: 400 })
  }

  try {
    const result = await openRequest({
      actor: auth.actor,
      resourceId,
      kind: parsed.data.kind,
      body: parsed.data.body,
    })
    if (result.ok) {
      return NextResponse.json(
        {
          requestId: result.requestId,
          message:
            parsed.data.kind === 'WITHDRAWAL'
              ? 'Your withdrawal request is recorded. We will remove the material and confirm when it is done.'
              : 'Your request is recorded. We will reply on this page.',
        },
        { status: 201 }
      )
    }

    const status =
      result.reason === 'NOT_YOURS'
        ? 404
        : result.reason === 'FORBIDDEN'
          ? 403
          : result.reason === 'DUPLICATE'
            ? 409
            : 400
    return NextResponse.json({ error: REASONS[result.reason], reason: result.reason }, { status })
  } catch (err) {
    return serverError('request open', err)
  }
}

const REASONS: Record<string, string> = {
  NOT_YOURS: 'Not found',
  EMPTY: 'Tell us what needs to change.',
  FORBIDDEN: 'Only an owner of this contributor account can withdraw material.',
  DUPLICATE: 'You already have a request of this kind open for this item.',
}
