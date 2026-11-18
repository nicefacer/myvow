import { NextResponse } from 'next/server'
import { resourceAttributionSummary } from '@/lib/knowledge/attribution'
import { requireActor, notFound, serverError } from '@/lib/knowledge/http'

/**
 * GET /api/knowledge/contributors/:id/resources/:resourceId/attribution
 *
 * How this item has been used, and how it was credited.
 *
 * Grouped by credit line rather than returned as a log, because the question
 * is "is it being credited correctly" and a thousand identical rows answer it
 * worse than one row with a count. Where two credit lines appear, that is the
 * finding: the grant changed, and the contributor can see both.
 *
 * There is nothing here about who was asking, because nothing is recorded. A
 * contributor is owed the account of how their work is used; a congregation
 * that could learn which member asked the assistant about adultery would make
 * the whole platform unsafe to use.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ contributorId: string; resourceId: string }> }
) {
  const { contributorId, resourceId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error

  try {
    const summary = await resourceAttributionSummary({ resourceId, contributorId })
    if (!summary) return notFound()
    return NextResponse.json({
      ...summary,
      note: 'We record that your material was used and the credit line it carried. We do not record who asked the question.',
    })
  } catch (err) {
    return serverError('attribution summary', err)
  }
}
