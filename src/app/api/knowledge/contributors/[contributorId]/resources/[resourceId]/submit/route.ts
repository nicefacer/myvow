import { NextResponse } from 'next/server'
import { submitForReview } from '@/lib/knowledge/review'
import { canUpload } from '@/lib/knowledge/contributor'
import { requireActor, forbidden, serverError } from '@/lib/knowledge/http'

/**
 * POST /api/knowledge/contributors/:id/resources/:resourceId/submit
 *
 * Puts a draft in the review queue.
 *
 * A separate act from uploading, deliberately: a librarian entering two
 * hundred bulletins gets the metadata right first, and nothing enters a queue
 * -- or costs anything -- until they say it is ready.
 *
 * An EDITOR may submit. Only an OWNER could have granted the permissions in
 * the first place, so by the time there is something to submit the rights
 * decision has already been taken by the person entitled to take it.
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ contributorId: string; resourceId: string }> }
) {
  const { contributorId, resourceId } = await params
  const auth = await requireActor(contributorId)
  if ('error' in auth) return auth.error
  if (!canUpload(auth.actor.role)) {
    return forbidden('Your role on this account can view material but not submit it.')
  }

  try {
    const result = await submitForReview({
      resourceId,
      contributorId,
      userId: auth.actor.userId,
    })
    if (result.ok) {
      return NextResponse.json({
        status: 'SUBMITTED',
        message:
          'Submitted. A member of the MyVow team reads every submission before anything is processed.',
      })
    }

    const status = result.reason === 'NOT_YOURS' ? 404 : result.reason === 'NOT_VERIFIED' ? 403 : 409
    return NextResponse.json({ error: MESSAGES[result.reason ?? 'WRONG_STATUS'], reason: result.reason }, { status })
  } catch (err) {
    return serverError('resource submit', err)
  }
}

const MESSAGES: Record<string, string> = {
  NOT_YOURS: 'Not found',
  NOT_VERIFIED:
    'Your registration has not been verified yet, so material cannot be submitted. We will email you when it is.',
  WRONG_STATUS: 'This item is not a draft, so there is nothing to submit.',
  NO_GRANT: 'This item has no permission grant. Add one before submitting it.',
  NO_AUTHOR:
    'Identify at least one author before submitting. Material we cannot attribute cannot be used.',
}
