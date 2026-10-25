import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { reopenAfterStepUp } from '@/lib/panic'
import { safeCallbackPath } from '@/lib/callback-url'

export const dynamic = 'force-dynamic'

/**
 * Where a member lands after the step-up code page, on her way back to a
 * conversation a safety lock or the panic control closed.
 *
 * The crisis screen used to reopen the chat itself, in the same breath as the
 * ceremony. A code is entered on another page, so reopening is now the first
 * thing that happens when she returns: the code page's `next` points here, this
 * reopens, and this sends her on to the page she was on.
 *
 * It is a GET that changes state, which is only safe because the request
 * carries no claim. Whether a code was entered is read from her own row, by
 * reopenAfterStepUp, from the step-up stamp that a remembered browser can never
 * set, and that stamp is spent by the reopening: a second request, a replayed
 * link or a cross-site navigation finds nothing to use. A safety lock clears the
 * stamp too, so a code entered before a lock cannot lift it. It acts on the
 * caller's own session only.
 *
 * Whether or not it reopened anything, it redirects: a refusal sends her back
 * to the crisis screen she came from, which is still locked and still offers
 * the code.
 */
export async function GET(request: NextRequest) {
  const to = safeCallbackPath(request.nextUrl.searchParams.get('to'), '/')
  // This route may not send a member to itself, or to any other API route: a
  // page is the only sensible place to come back to.
  const destination = to === '/api' || to.startsWith('/api/') ? '/' : to

  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  const user = email
    ? await prisma.user.findUnique({ where: { email }, select: { id: true } })
    : null

  if (!user) {
    return NextResponse.redirect(
      new URL(`/auth/c/login?callbackUrl=${encodeURIComponent(destination)}`, request.url)
    )
  }

  await reopenAfterStepUp(user.id)
  return NextResponse.redirect(new URL(destination, request.url))
}
