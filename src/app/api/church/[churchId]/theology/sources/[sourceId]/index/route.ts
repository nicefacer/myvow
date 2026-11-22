/**
 * Supplying an institutional source's text, and indexing it.
 *
 * Runs inline rather than through a job row, which is a deliberate difference
 * from sermon ingestion. A sermon's long step is TRANSCRIPTION -- minutes of
 * audio through a speech model -- which cannot finish inside a request and has
 * to survive a process restart. An institutional source arrives as text
 * already, so the only work here is chunking and embedding, and the deployment
 * is Contabo plus Azure rather than a serverless platform, so a request that
 * takes half a minute is allowed.
 *
 * The ceiling in src/lib/theology/indexing.ts is what keeps that true. A work
 * past it is refused with the instruction to register it as several sources,
 * which is also the better shape for a citation: "volume 2, chapter 4" is more
 * useful to a reader than a single row called "collected works".
 *
 * Re-indexing is allowed and idempotent -- it replaces the passages rather
 * than adding to them -- so a corrected transcript is one call.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import { SourceRejectedError } from '@/lib/theology/sources'
import { MAX_SOURCE_CHARS, indexSource } from '@/lib/theology/indexing'

export const dynamic = 'force-dynamic'

/** The body worth reading at all: the text plus a little slack for JSON. */
const MAX_BODY_BYTES = MAX_SOURCE_CHARS * 4 + 64 * 1024

export async function POST(
  req: Request,
  { params }: { params: Promise<{ churchId: string; sourceId: string }> }
) {
  const { churchId, sourceId } = await params

  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Refused before the body is buffered: req.json() reads all of it.
  const declaredLength = Number(req.headers.get('content-length') ?? '0')
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'That text is too large.' }, { status: 413 })
  }

  // Ownership checked here as well as inside indexSource, because indexSource
  // takes a source id and knows nothing about who is calling: a church admin
  // has no business indexing another congregation's source.
  const owned = await prisma.theologicalSource.findFirst({
    where: { id: sourceId, churchId },
    select: { id: true },
  })
  if (!owned) {
    return NextResponse.json(
      { error: 'That source does not belong to this church.' },
      { status: 404 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 })
  }
  const text = typeof (body as { text?: unknown })?.text === 'string' ? (body as { text: string }).text : ''
  if (!text.trim()) {
    return NextResponse.json({ error: 'Provide the text to index.' }, { status: 400 })
  }

  try {
    const result = await indexSource({ sourceId, text })
    return NextResponse.json({ status: 'READY', ...result })
  } catch (err) {
    if (err instanceof SourceRejectedError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    // The source has already been marked FAILED by indexSource, so the church
    // sees a state it can retry rather than a source that silently returns
    // nothing. The underlying message stays in the server log.
    console.error('[theology] indexing failed', err instanceof Error ? err.message : err)
    return NextResponse.json(
      { error: 'Indexing failed. The source is marked failed; try again.' },
      { status: 500 }
    )
  }
}
