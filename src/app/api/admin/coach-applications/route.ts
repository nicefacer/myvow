import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { userFromSession, isAdminRole } from '@/lib/security/session-user'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { ensureProfileForUser } from '@/lib/coach-storefront/profile'
import { notify } from '@/lib/notifications/notify'

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']
const ALLOWED_STATUS = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'] as const

/** Move an application through review, and grant the COACH role on approval. */
export async function PATCH(request: NextRequest) {
  const session = await getServerSession(authOptions)
  // Role from the database, not the session token: see src/lib/security/session-user.ts.
  const caller = await userFromSession(session)
  const role = caller?.role ?? null

  if (!role || !ADMIN_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Each decision emails the applicant (notify below).
  const limited = emailRateLimit('admin-coach-decision', caller!.id, EMAIL_LIMITS.staffDecision)
  if (limited) return limited

  const { id, status, notes } = await request.json().catch(() => ({}))

  if (!id || !ALLOWED_STATUS.includes(status)) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
  }

  const application = await prisma.coachApplication.findUnique({ where: { id } })
  if (!application) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 })
  }

  const reviewerId = caller!.id

  const updated = await prisma.coachApplication.update({
    where: { id },
    data: {
      status,
      reviewerId,
      reviewerNotes: notes ?? application.reviewerNotes,
      reviewedAt: new Date(),
    },
  })

  // Before the storefront work, not after it. These four steps are not in one
  // transaction, so a throw in ensureProfileForUser used to leave the
  // application APPROVED and the account COACH with no audit row at all -- a
  // real status change with no trail. The storefront handle is therefore no
  // longer part of the payload: keeping it would mean creating the storefront
  // first, which is the ordering that loses the trail.
  await logAudit({
    userId: reviewerId,
    userEmail: session!.user?.email ?? undefined,
    action: 'UPDATE',
    entity: 'CoachApplication',
    entityId: id,
    changes: { status: { old: application.status, new: status } },
  })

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
      await ensureProfileForUser(
        account.id,
        [account.firstName, account.lastName].filter(Boolean).join(' ') || application.email
      )

      // Slice 25b: through notify() so it honours the applicant's channels
      // (an approval is worth an email by default) instead of a bare row.
      await notify({
        userId: account.id,
        category: 'approvals',
        severity: 'ACTION',
        title: 'Your coach application was approved',
        message:
          'Welcome aboard. Your storefront has been created as a draft -- open My Services to fill it in and publish it.',
        link: '/coach/provider-dashboard/pricing',
      })
    }
  } else if (status === 'REJECTED') {
    const account = application.userId
      ? await prisma.user.findUnique({ where: { id: application.userId }, select: { id: true } })
      : await prisma.user.findUnique({ where: { email: application.email }, select: { id: true } })
    if (account) {
      await notify({
        userId: account.id,
        category: 'approvals',
        title: 'Your coach application was not approved',
        message: 'Thank you for applying. Your coach application was not approved this time.',
        link: null,
      })
    }
  }

  return NextResponse.json({ success: true, application: updated })
}
