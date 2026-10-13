import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { notify } from '@/lib/notifications/notify'

/**
 * Where an author lands when told about a decision on their submission.
 *
 * Per entity type, because the useful destination is the dashboard page that
 * lists their own submissions of that kind -- not the public page, which for
 * a rejection does not have the item on it at all.
 */
const CONTENT_LINK = {
  BLOG_POST: '/coach/provider-dashboard/blog',
  EVENT: '/coach/provider-dashboard/events',
  PRODUCT: '/coach/provider-dashboard/shop',
} as const

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const userRole = session ? (session.user as any).role : null
  
  if (userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Fetch pending content from all models
  const [blogs, events, products] = await Promise.all([
    prisma.blogPost.findMany({ where: { status: 'PENDING_APPROVAL' }, select: { id: true, title: true, status: true, createdAt: true, authorId: true } }),
    prisma.event.findMany({ where: { status: 'PENDING_APPROVAL' }, select: { id: true, title: true, status: true, createdAt: true } }),
    prisma.product.findMany({ where: { status: 'PENDING_APPROVAL' }, select: { id: true, name: true, status: true, createdAt: true } }),
  ])

  // Normalize data for the frontend queue
  const queue = [
    ...blogs.map(b => ({ id: b.id, title: b.title, type: 'BLOG_POST', status: b.status, createdAt: b.createdAt, authorId: b.authorId })),
    ...events.map(e => ({ id: e.id, title: e.title, type: 'EVENT', status: e.status, createdAt: e.createdAt, authorId: null })), // events might not have authorId directly mapped
    ...products.map(p => ({ id: p.id, title: p.name, type: 'PRODUCT', status: p.status, createdAt: p.createdAt, authorId: null })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  return NextResponse.json({ queue })
}

export async function PATCH(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const userRole = session ? (session.user as any).role : null
  
  if (userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { entityId, entityType, action, reason } = await request.json()

  if (!entityId || !entityType || !['APPROVE', 'REJECT'].includes(action)) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
  }
  if (reason !== undefined && (typeof reason !== 'string' || reason.length > 1000)) {
    return NextResponse.json({ error: 'Invalid reason' }, { status: 400 })
  }

  const isApproval = action === 'APPROVE'
  let result
  let authorId = null
  let title = ''

  try {
    switch (entityType) {
      case 'BLOG_POST':
        result = await prisma.blogPost.update({
          where: { id: entityId },
          data: { status: isApproval ? 'PUBLISHED' : 'DRAFT' },
        })
        authorId = result.authorId
        title = result.title
        break
      case 'EVENT':
        result = await prisma.event.update({
          where: { id: entityId },
          data: { status: isApproval ? 'PUBLISHED' : 'DRAFT' },
        })
        // `submittedByUserId` is set when a member promoted this event
        // rather than staff creating it (Slice 2 commerce-content). It was
        // not read here, so a member who submitted an event was never told
        // the outcome -- the decision landed silently and they had to go
        // looking. Null for NGO-created events, which have no submitter to
        // tell.
        authorId = result.submittedByUserId
        title = result.title
        break
      case 'PRODUCT':
        result = await prisma.product.update({
          where: { id: entityId },
          data: {
            status: isApproval ? 'PUBLISHED' : 'DRAFT',
            // Slice 23: MyVow Shopping takes member listings, so an approval
            // is now an auditable act -- who let this onto the shop, and when.
            // Cleared on a rejection so a re-approval records the new decision
            // rather than the old one.
            sellerApprovedAt: isApproval ? new Date() : null,
            // A rejection without a reason leaves the seller an alert saying
            // "sent back" and nothing to act on. Cleared on approval so a
            // stale reason does not sit on a live listing.
            rejectionReason: isApproval ? null : (reason ?? null),
          },
        })
        // sellerUserId is null for the NGO's own stock, which has no
        // submitter to tell.
        authorId = result.sellerUserId
        title = result.name
        break
      default:
        return NextResponse.json({ error: 'Unsupported entity type' }, { status: 400 })
    }

    // Tell the author, through notify() so the decision reaches whichever
    // channels they asked for rather than only an in-app row they may not
    // see for days. Category `store`: this is the outcome of something they
    // submitted to be published, which is the bucket listing decisions
    // travel under.
    if (authorId) {
      await notify({
        userId: authorId,
        category: 'store',
        title: `Content ${isApproval ? 'approved' : 'rejected'}`,
        message: isApproval
          ? `Your content "${title}" has been approved and published.`
          : `Your content "${title}" was sent back to drafts.${reason ? ` ${reason}` : ''}`,
        link: CONTENT_LINK[entityType as keyof typeof CONTENT_LINK] ?? '/notifications',
      })
    }

    return NextResponse.json({ success: true, result })
  } catch (error) {
    console.error('Error updating content status:', error)
    return NextResponse.json({ error: 'Failed to update content' }, { status: 500 })
  }
}
