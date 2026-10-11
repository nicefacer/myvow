import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { ensureProfileForUser } from '@/lib/coach-storefront/profile'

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

  let storefrontHandle: string | undefined

  // Approving promotes the linked account so they can reach the coach portal.
  if (status === 'APPROVED') {
    const account = application.userId
      ? await prisma.user.findUnique({ where: { id: application.userId } })
      : await prisma.user.findUnique({ where: { email: application.email } })

    if (account) {
      await prisma.user.update({ where: { id: account.id }, data: { role: 'COACH' } })

      // Promotion alone left the coach with no storefront, so My Services
      // showed "Set up your public coach profile first" with nothing to
      // click. The profile is created unpublished; she fills it in and
      // publishes it herself.
      const storefront = await ensureProfileForUser(
        account.id,
        [account.firstName, account.lastName].filter(Boolean).join(' ') || application.email
      )
      storefrontHandle = storefront.handle

      await prisma.notification.create({
        data: {
          userId: account.id,
          type: 'system',
          title: 'Your coach application was approved',
          message:
            'Welcome aboard. Your storefront has been created as a draft -- open My Services to fill it in and publish it.',
          link: '/coach/provider-dashboard/pricing',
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
    changes: {
      status: { old: application.status, new: status },
      ...(storefrontHandle ? { storefrontHandle: { new: storefrontHandle } } : {}),
    },
  })

  return NextResponse.json({ success: true, application: updated })
}
