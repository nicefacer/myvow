import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { requireFeature } from '@/lib/plans'
import {
  createGroupApplication,
  listMyApplications,
  GroupApplicationValidationError,
} from '@/lib/groups/applications'
import { notifyAdmins } from '@/lib/notifications/emit'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'

/**
 * POST /api/groups/applications -- submit a group leader application
 * (STANDER+, gated via plans.ts's 'community_groups' feature -- a FREE
 * caller gets the same 402-style upgrade gate result other paid features
 * use, e.g. src/app/api/prayer-circles/route.ts). Replaces v1 instant
 * `POST /api/groups` create.
 *
 * GET /api/groups/applications -- the caller's own applications + status.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Each application emails the admins (notifyAdmins below).
  const limited = emailRateLimit('group-application', user.id, EMAIL_LIMITS.memberToStaff)
  if (limited) return limited

  const gate = await requireFeature(user.id, 'community_groups')
  if (!gate.ok) return NextResponse.json(gate, { status: gate.status })

  const body = await req.json().catch(() => null)
  try {
    const application = await createGroupApplication(user.id, body)
    // Slice 25b: group applications are an admin queue.
    await notifyAdmins({
      severity: 'ACTION',
      title: 'New group application',
      message: `"${application.groupName}" is waiting for review.`,
      link: '/admin/group-applications',
    })
    return NextResponse.json({ application }, { status: 201 })
  } catch (err) {
    if (err instanceof GroupApplicationValidationError) {
      return NextResponse.json({ error: err.message, issues: err.issues }, { status: 400 })
    }
    throw err
  }
}

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const applications = await listMyApplications(user.id)
  return NextResponse.json({ applications })
}
