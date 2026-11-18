import { NextResponse } from 'next/server'
import { z } from 'zod'
import { claimForReview, decideReview } from '@/lib/knowledge/review'
import { requireStaff, serverError } from '@/lib/knowledge/http'

/**
 * POST /api/admin/knowledge/review/:resourceId
 *
 * Claims a submission, or records the decision on one.
 *
 * Accepting is the act that spends money (transcription is paid for per
 * recording) and makes material citable, so it is a named staff member's
 * decision and it queues the work itself. Refusing and asking for changes both
 * require a note: the contributor has handed over something they value, and
 * "no" with no reason reads as a judgement on the material and sometimes on
 * them.
 */
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('claim') }),
  z.object({
    action: z.literal('decide'),
    decision: z.enum(['ACCEPT', 'NEEDS_CHANGES', 'REJECT']),
    note: z.string().trim().max(1000).optional(),
  }),
])

export async function POST(req: Request, { params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = await params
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
    if (parsed.data.action === 'claim') {
      const ok = await claimForReview({ resourceId, staffUserId: auth.staffUserId })
      if (!ok) {
        return NextResponse.json(
          { error: 'That submission is no longer waiting for review.' },
          { status: 409 }
        )
      }
      return NextResponse.json({ status: 'UNDER_REVIEW' })
    }

    const result = await decideReview({
      resourceId,
      staffUserId: auth.staffUserId,
      decision: parsed.data.decision,
      note: parsed.data.note ?? null,
    })
    if (!result.ok) {
      const status = result.reason === 'UNKNOWN' ? 404 : result.reason === 'NEEDS_NOTE' ? 400 : 409
      return NextResponse.json(
        {
          error:
            result.reason === 'NEEDS_NOTE'
              ? 'Write a note. The contributor is shown it, and a refusal with no reason is not an answer.'
              : result.reason === 'UNKNOWN'
                ? 'Not found'
                : 'That submission has already moved on.',
          reason: result.reason,
        },
        { status }
      )
    }
    return NextResponse.json(result)
  } catch (err) {
    return serverError('review decision', err)
  }
}
