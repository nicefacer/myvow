import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { acknowledgeRequest, resolveRequest, withdrawResource } from '@/lib/knowledge/requests'
import { azureBlob } from '@/lib/storage/blob'
import { requireStaff, notFound, serverError } from '@/lib/knowledge/http'

/**
 * POST /api/admin/knowledge/requests/:requestId
 *
 * Working a correction, an attribution change or a withdrawal.
 *
 * Three actions, and the asymmetry between them is the point:
 *
 *   acknowledge -- staff have seen it. Shown to the contributor so they stop
 *                  wondering whether the form worked.
 *   resolve     -- for a correction or an attribution change. Refused for a
 *                  withdrawal, so that one can never be marked RESOLVED by
 *                  somebody who did nothing.
 *   withdraw    -- honours a withdrawal. Deletes the text, the passages and
 *                  the stored file, resolves the request, and leaves the
 *                  tombstone that proves it happened.
 *
 * There is no "decline a withdrawal" here. A contributor's right to take their
 * material back is what makes it safe to contribute, and a queue where that
 * right is discretionary is not the promise the portal makes.
 */
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('acknowledge') }),
  z.object({
    action: z.literal('resolve'),
    resolution: z.string().trim().min(1).max(2000),
    declined: z.boolean().optional(),
  }),
  z.object({ action: z.literal('withdraw'), reason: z.string().trim().min(1).max(500) }),
])

export async function POST(req: Request, { params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params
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
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  }

  try {
    const request = await prisma.resourceRequest.findUnique({
      where: { id: requestId },
      select: { id: true, kind: true, status: true, resourceId: true, contributorId: true },
    })
    if (!request) return notFound()

    if (parsed.data.action === 'acknowledge') {
      const ok = await acknowledgeRequest({ requestId, staffUserId: auth.staffUserId })
      return ok
        ? NextResponse.json({ status: 'ACKNOWLEDGED' })
        : NextResponse.json({ error: 'That request is not open.' }, { status: 409 })
    }

    if (parsed.data.action === 'resolve') {
      const result = await resolveRequest({
        requestId,
        staffUserId: auth.staffUserId,
        resolution: parsed.data.resolution,
        declined: parsed.data.declined,
      })
      if (!result.ok) {
        return NextResponse.json(
          {
            error:
              result.reason === 'USE_WITHDRAW'
                ? 'A withdrawal is honoured, not resolved. Use the withdraw action.'
                : result.reason === 'ALREADY_CLOSED'
                  ? 'That request has already been closed.'
                  : 'Not found',
            reason: result.reason,
          },
          { status: result.reason === 'UNKNOWN' ? 404 : 409 }
        )
      }
      return NextResponse.json({ status: parsed.data.declined ? 'DECLINED' : 'RESOLVED' })
    }

    const contributor = await prisma.knowledgeContributor.findUnique({
      where: { id: request.contributorId },
      select: { displayName: true },
    })
    const result = await withdrawResource({
      resourceId: request.resourceId,
      reason: parsed.data.reason,
      requester: contributor?.displayName ?? 'the contributor',
      actorUserId: auth.staffUserId,
      actor: 'STAFF',
      requestId,
      blob: azureBlob,
    })
    if (!result.ok) {
      return NextResponse.json(
        {
          error:
            result.reason === 'ALREADY_WITHDRAWN'
              ? 'That material has already been withdrawn.'
              : 'Not found',
        },
        { status: result.reason === 'UNKNOWN' ? 404 : 409 }
      )
    }
    // The storage outcome is reported rather than hidden: a withdrawal that
    // left the file behind has still taken effect, and the sweep retries it,
    // but whoever pressed the button should know.
    return NextResponse.json({
      status: 'WITHDRAWN',
      passagesDeleted: result.passagesDeleted,
      objectDeleted: result.objectDeleted,
    })
  } catch (err) {
    return serverError('request action', err)
  }
}
