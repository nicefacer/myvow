import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'
import { notify } from '@/lib/notifications/notify'

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const userRole = (await userFromSession(session))?.role ?? null
  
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
  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const reviewer = await userFromSession(session)
  const userRole = reviewer?.role ?? null

  if (userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Each decision emails the author (notify below).
  const limited = emailRateLimit('admin-content-decision', reviewer!.id, EMAIL_LIMITS.staffDecision)
  if (limited) return limited

  const { entityId, entityType, action } = await request.json()

  if (!entityId || !entityType || !['APPROVE', 'REJECT'].includes(action)) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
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
        title = result.title
        break
      case 'PRODUCT': {
        // Slice 23: a digital product cannot go on sale without the file a
        // buyer downloads -- approving it would sell nothing.
        const current = await prisma.product.findUnique({
          where: { id: entityId },
          select: { isPhysical: true, digitalMediaId: true },
        })
        if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })
        if (isApproval && !current.isPhysical && !current.digitalMediaId) {
          return NextResponse.json({ error: 'This digital product has no file attached yet.' }, { status: 409 })
        }
        result = await prisma.product.update({
          where: { id: entityId },
          data: { status: isApproval ? 'PUBLISHED' : 'DRAFT' },
        })
        // The seller (null for MyVow's own goods) hears the decision.
        authorId = result.sellerUserId
        title = result.name
        break
      }
      default:
        return NextResponse.json({ error: 'Unsupported entity type' }, { status: 400 })
    }

    // Send Notification to author if known
    if (authorId) {
      // Slice 25b: through notify() so the author's channel preferences apply.
      await notify({
        userId: authorId,
        category: 'approvals',
        title: `Content ${isApproval ? 'Approved' : 'Rejected'}`,
        message: `Your content "${title}" has been ${isApproval ? 'approved and published' : 'rejected and returned to drafts'}.`,
      })
    }

    return NextResponse.json({ success: true, result })
  } catch (error) {
    console.error('Error updating content status:', error)
    return NextResponse.json({ error: 'Failed to update content' }, { status: 500 })
  }
}
