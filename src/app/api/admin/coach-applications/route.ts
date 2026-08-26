import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']
const ALLOWED_STATUS = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'] as const

/** Move an application through review, and grant the COACH role on approval. */
export async function PATCH(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const role = session ? (session.user as any).role : null

  if (!role || !ADMIN_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id, status, notes } = await request.json().catch(() => ({}))

  if (!id || !ALLOWED_STATUS.includes(status)) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
  }

  const application = await prisma.coachApplication.findUnique({ where: { id } })
  if (!application) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 })
  }

  const reviewerId = (session!.user as any).id as string

  const updated = await prisma.coachApplication.update({
    where: { id },
    data: {
      status,
      reviewerId,
      reviewerNotes: notes ?? application.reviewerNotes,
      reviewedAt: new Date(),
    },
  })

  // Approving promotes the linked account so they can reach the coach portal.
  if (status === 'APPROVED') {
    const account = application.userId
      ? await prisma.user.findUnique({ where: { id: application.userId } })
      : await prisma.user.findUnique({ where: { email: application.email } })

    if (account) {
      await prisma.user.update({ where: { id: account.id }, data: { role: 'COACH' } })

      await prisma.notification.create({
        data: {
          userId: account.id,
          type: 'system',
          title: 'Your coach application was approved',
          message:
            'Welcome aboard. Sign in to the coach portal to set up your profile and start taking clients.',
          link: '/coach/provider-dashboard',
        },
      })
    }
  }

  await logAudit({
    userId: reviewerId,
    userEmail: session!.user?.email ?? undefined,
    action: 'UPDATE',
    entity: 'CoachApplication',
    entityId: id,
    changes: { status: { old: application.status, new: status } },
  })

  return NextResponse.json({ success: true, application: updated })
}
