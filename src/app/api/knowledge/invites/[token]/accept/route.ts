import { NextResponse } from 'next/server'
import { acceptInvite } from '@/lib/knowledge/contributor'
import { signedInUserId, unauthorized, serverError } from '@/lib/knowledge/http'

/**
 * POST /api/knowledge/invites/:token/accept
 *
 * Accepts an invitation to act for a contributor.
 *
 * The invitation names a user, and accepting someone else's is not acceptance:
 * the token alone is not enough, which is what stops a forwarded link enrolling
 * whoever opens it. The token is cleared in the same conditional update that
 * activates the membership, so a replayed request enrols nobody twice.
 *
 * Both refusals answer 404 with the same words. Distinguishing "no such
 * invitation" from "that invitation is not yours" would tell whoever holds a
 * forwarded link that it is real.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const userId = await signedInUserId()
  if (!userId) return unauthorized()

  try {
    const result = await acceptInvite({ token, userId })
    if (!result.ok) {
      return NextResponse.json(
        { error: 'That invitation is not valid, or it was not sent to this account.' },
        { status: 404 }
      )
    }
    return NextResponse.json({ contributorId: result.contributorId })
  } catch (err) {
    return serverError('invite accept', err)
  }
}
