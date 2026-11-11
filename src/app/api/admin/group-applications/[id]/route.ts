import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { approveApplication, rejectApplication } from '@/lib/groups/applications'
import { notifyUser } from '@/lib/notifications/emit'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) return null
  return user
}

const patchSchema = z.object({
  action: z.enum(['approve', 'reject']),
  note: z.string().trim().max(2000).optional().nullable(),
})

type Params = { params: Promise<{ id: string }> }

/**
 * PATCH /api/admin/group-applications/[id] -- approve or reject one
 * application. Approve creates the listed Group + OWNER membership
 * (see approveApplication); a second approve/reject on an already-decided
 * application is a guarded no-op, not an error.
 */
export async function PATCH(req: Request, { params }: Params) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Each decision emails the applicant (notifyUser below).
  const limited = emailRateLimit('admin-group-decision', admin.id, EMAIL_LIMITS.staffDecision)
  if (limited) return limited

  const { id } = await params
  const existing = await prisma.groupApplication.findUnique({ where: { id }, select: { id: true } })
  if (!existing) return NextResponse.json({ error: 'Application not found' }, { status: 404 })

  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  if (parsed.data.action === 'approve') {
    const result = await approveApplication(admin.id, id)
    // Slice 25b: only on the transition, so a repeated approve sends nothing.
    if (result.applied && result.application) {
      await notifyUser(result.application.applicantUserId, {
        category: 'approvals',
        title: 'Your group was approved',
        message: `"${result.application.groupName}" is now listed. You can invite members and start meeting.`,
        area: 'notifications',
      })
    }
    return NextResponse.json({ application: result.application, group: result.group, applied: result.applied })
  }

  const result = await rejectApplication(admin.id, id, parsed.data.note?.trim() || null)
  if (result.applied && result.application) {
    await notifyUser(result.application.applicantUserId, {
      category: 'approvals',
      title: 'Your group application was not approved',
      message: `"${result.application.groupName}" was not approved. See the note on your application for details.`,
      area: 'notifications',
    })
  }
  return NextResponse.json({ application: result.application, applied: result.applied })
}
