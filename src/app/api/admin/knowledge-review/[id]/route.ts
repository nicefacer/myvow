/**
 * A reviewer's decision on one submitted document.
 *
 * Authorises through adminPageActorFrom, so the same grant that opens the page
 * admits the call, and a refusal answers in the 401 shape the rest of the
 * admin API uses rather than redirecting an API client to a login page.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { adminPageActorFrom } from '@/lib/admin-pages/access'
import {
  recordReviewDecision,
  ReviewDecisionError,
  type ReviewDecision,
} from '@/lib/knowledge/submission-review'

const DECISIONS: ReviewDecision[] = ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED']

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const actorId = await adminPageActorFrom(await getServerSession(authOptions), 'knowledge-submissions')
  if (!actorId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await context.params

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 })
  }

  const decision = (body as { decision?: unknown })?.decision
  if (typeof decision !== 'string' || !DECISIONS.includes(decision as ReviewDecision)) {
    return NextResponse.json(
      { error: `decision must be one of ${DECISIONS.join(', ')}.` },
      { status: 400 }
    )
  }

  const rawNote = (body as { note?: unknown })?.note
  const note = typeof rawNote === 'string' ? rawNote : null

  try {
    await recordReviewDecision({
      documentId: id,
      decision: decision as ReviewDecision,
      reviewerUserId: actorId,
      note,
    })
  } catch (err) {
    // A missing reason is the reviewer's mistake, not a server fault, and its
    // message is written for them to read, so it is the one case passed
    // through. Anything else is answered with a fixed sentence: Prisma's
    // messages carry absolute paths and a listing of the surrounding source,
    // and handing those to a browser publishes the server's internals.
    if (err instanceof ReviewDecisionError) {
      return NextResponse.json({ error: err.message }, { status: 400 })
    }
    console.error('[knowledge-review] decision failed', err)
    return NextResponse.json({ error: 'That decision could not be recorded.' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
