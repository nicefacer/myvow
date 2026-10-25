import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { listPendingPayouts } from '@/lib/money/queue'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/money/payouts -- the queue a named administrator decides.
 *
 * Every payout that can still be authorised or rejected, oldest request first,
 * with the amount, the seller, the queue position and the result of the
 * automatic Stripe check (including why it did not pass). Without this read
 * nothing in the application ever showed a payoutId, so the authorise and
 * reject routes were unreachable in practice and a claimed balance had no way
 * back. The same guard shape as those routes: the session names the caller, the
 * role comes from the database and never the request, and anyone who is not
 * ADMIN or SUPER_ADMIN gets 403.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Only digits: "50.5", "1e3" and "-1" are not whole numbers of rows, and
  // listPendingPayouts refuses anything outside its own range anyway.
  const raw = (new URL(req.url).searchParams.get('limit') ?? '').trim()
  const limit = /^[0-9]+$/.test(raw) ? Number.parseInt(raw, 10) : undefined

  try {
    return NextResponse.json(await listPendingPayouts(limit === undefined ? {} : { limit }))
  } catch (err) {
    if (err instanceof RangeError) return NextResponse.json({ error: err.message }, { status: 400 })
    console.error('[money] listing the payout queue failed', err)
    return NextResponse.json({ error: 'Could not read the payout queue.' }, { status: 500 })
  }
}
