import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { notifyAdmins } from '@/lib/notifications/emit'
import { ListingError, updateListing } from '@/lib/listings/listings'

type Params = { params: Promise<{ id: string }> }

/**
 * PATCH /api/promotions/[id] -- edit an event/program listing that is waiting
 * for review or was sent back for changes, and resubmit it (Slice 25c). Owner
 * only; another person's id is a 404.
 */
export async function PATCH(req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `listing-edit:${user.id}`, limit: 30, windowMs: 60 * 60_000 })
  if (!success) return NextResponse.json({ error: 'Too many edits. Try again later.' }, { status: 429 })

  const { id } = await params
  try {
    const promotion = await updateListing(user.id, id, await req.json().catch(() => null))
    await notifyAdmins(
      {
        severity: 'ACTION',
        title: 'Listing resubmitted',
        message: `"${(promotion.details as { title?: string }).title ?? 'A listing'}" was edited and is waiting for review.`,
        link: '/admin/promotions',
      },
      { staff: true, exclude: user.id }
    )
    return NextResponse.json({ promotion })
  } catch (err) {
    if (err instanceof ListingError) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }
}
