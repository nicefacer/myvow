/**
 * Assembling a comparison brief.
 *
 * POST rather than GET with a query string, for one reason: the question text
 * is the sensitive part. "Can I remarry after what my husband did" in a URL
 * ends up in an access log, a referrer header and a browser history, none of
 * which this codebase controls. In a body it ends up in none of them, and the
 * audit row stores only its hash.
 *
 * The brief itself is assembled by src/lib/theology/comparison.ts. This
 * handler does three things and no more: resolve who is asking (never from the
 * request body), bound what they may ask for, and hand back what the engine
 * produced.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { clientIpFrom } from '@/lib/client-headers'
import { compare } from '@/lib/theology/comparison'
import { ownerForChurch } from '@/lib/knowledge/owner'
import { scriptureContextFor } from '@/lib/knowledge/tradition'
import { PLATFORM_SCRIPTURE_CONTEXT } from '@/lib/scripture/context'
import { MAX_COMPARISON_LIMIT } from '@/lib/theology/search'
import { anonymousViewer, viewerForEmail } from '@/lib/theology/viewer'
import { sermonAiAdapter } from '@/lib/sermons/ai'

export const dynamic = 'force-dynamic'

/** Long enough for a real research question, short enough not to be an essay. */
const MAX_QUERY_CHARS = 500

/**
 * Retrieval costs an embedding call and a vector scan across the shared
 * corpus, so briefs are limited per caller. Keyed on the subject token for a
 * signed-in reader and on the IP otherwise -- an IP alone would throttle a
 * whole church sharing an office connection.
 */
const BRIEFS_PER_MINUTE = 12

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const viewer = session?.user?.email
    ? await viewerForEmail(session.user.email)
    : anonymousViewer()

  const limiterKey = viewer.subjectId
    ? `theology-compare:subject:${viewer.subjectId}`
    : `theology-compare:ip:${clientIpFrom(req.headers) ?? 'unknown'}`
  const limited = rateLimit({ key: limiterKey, limit: BRIEFS_PER_MINUTE, windowMs: 60_000 })
  if (!limited.success) {
    return NextResponse.json(
      { error: 'That is a lot of briefs in one minute. Try again shortly.' },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 })
  }

  const payload = (body ?? {}) as {
    query?: unknown
    questionId?: unknown
    passageLimit?: unknown
  }

  const query = typeof payload.query === 'string' ? payload.query.trim() : ''
  const questionId = typeof payload.questionId === 'string' ? payload.questionId.trim() : ''

  if (!query && !questionId) {
    return NextResponse.json(
      { error: 'Ask a question, or name one of the curated subjects.' },
      { status: 400 }
    )
  }
  if (query.length > MAX_QUERY_CHARS) {
    return NextResponse.json(
      { error: `Keep the question under ${MAX_QUERY_CHARS} characters.` },
      { status: 400 }
    )
  }

  const requested = Number(payload.passageLimit)
  const passageLimit =
    Number.isInteger(requested) && requested > 0
      ? Math.min(requested, MAX_COMPARISON_LIMIT)
      : undefined

  // Which Bible this brief's passages are screened against. The viewer's own
  // library when they belong to a church; the platform's canon only when there
  // is genuinely nobody behind the request, which is what anonymousViewer is.
  // Resolved here rather than defaulted inside the engine, because
  // src/lib/scripture/context.ts forbids a silent fallback on any path that
  // reaches a reader. ownerForChurch creates the owner on first use, as the
  // chat route's own resolution does, so a church that has never uploaded
  // resolves rather than throwing.
  const scripture = viewer.churchIds[0]
    ? await scriptureContextFor(await ownerForChurch(viewer.churchIds[0]))
    : PLATFORM_SCRIPTURE_CONTEXT

  try {
    const brief = await compare({
      scope: viewer.scope,
      scripture,
      query: query || undefined,
      questionId: questionId || undefined,
      subjectId: viewer.subjectId,
      // The audit row records one tenancy. A reader belonging to two churches
      // gets the first, which is enough to answer "whose scope was this" and
      // avoids an array column nothing would read.
      churchId: viewer.churchIds[0] ?? null,
      passageLimit,
      // Retrieval is best-effort inside the engine: an embeddings outage
      // narrows the brief to its curated positions rather than failing it.
      embed: async (text: string) => {
        const [vector] = await sermonAiAdapter.embed([text])
        return vector
      },
    })

    return NextResponse.json({ brief })
  } catch (err) {
    // The message stays in the server log. A database or model error has no
    // business in a browser.
    console.error('[theology] brief assembly failed', err instanceof Error ? err.message : err)
    return NextResponse.json(
      { error: 'The brief could not be assembled. Please try again.' },
      { status: 500 }
    )
  }
}
