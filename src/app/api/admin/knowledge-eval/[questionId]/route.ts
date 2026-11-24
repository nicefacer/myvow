/**
 * A leader's verdicts on which passages answer one captured question.
 *
 * Authorises through adminPageActorFrom, so the same grant that opens the page
 * admits the call. That grant is load-bearing here: the queue behind it shows
 * the words members typed to a counselling assistant, which they consented to
 * a leader of their own library reading and to nobody else.
 *
 * Takes every verdict for a question in one request rather than one per click.
 * A judge works through a list and then moves on, and a partial set of
 * verdicts spread over a dozen requests is how half-judged questions end up in
 * an evaluation set.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { adminPageActorFrom } from '@/lib/admin-pages/access'
import { EvalJudgementError, recordJudgement } from '@/lib/knowledge/eval-judging'

/** One request cannot judge more passages than a pool could hold. */
const MAX_VERDICTS = 100

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ questionId: string }> }
) {
  const actorId = await adminPageActorFrom(await getServerSession(authOptions), 'knowledge-eval')
  if (!actorId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { questionId } = await context.params

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 })
  }

  const verdicts = (body as { verdicts?: unknown })?.verdicts
  if (!Array.isArray(verdicts) || verdicts.length === 0) {
    return NextResponse.json({ error: 'Send at least one verdict.' }, { status: 400 })
  }
  if (verdicts.length > MAX_VERDICTS) {
    return NextResponse.json(
      { error: `A question cannot carry more than ${MAX_VERDICTS} verdicts.` },
      { status: 400 }
    )
  }

  for (const verdict of verdicts) {
    const passageKey = (verdict as { passageKey?: unknown })?.passageKey
    const relevant = (verdict as { relevant?: unknown })?.relevant
    if (typeof passageKey !== 'string' || typeof relevant !== 'boolean') {
      return NextResponse.json(
        { error: 'Each verdict needs a passageKey and a relevant boolean.' },
        { status: 400 }
      )
    }
    try {
      await recordJudgement({ questionId, passageKey, relevant, judgedByUserId: actorId })
    } catch (err) {
      // A malformed key is the caller's mistake. Everything else -- including
      // the trigger refusing a judgement that crosses libraries -- is answered
      // with a fixed sentence: a Prisma message carries absolute paths and a
      // listing of the surrounding source, and handing those to a browser
      // publishes the server's internals.
      if (err instanceof EvalJudgementError) {
        return NextResponse.json({ error: err.message }, { status: 400 })
      }
      console.error('[knowledge-eval] judgement failed', err)
      return NextResponse.json(
        { error: 'That judgement could not be recorded.' },
        { status: 500 }
      )
    }
  }

  return NextResponse.json({ ok: true, recorded: verdicts.length })
}
