import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { recordPlanDayComplete } from '@/lib/gamification'
import { refuseIfCounselingClosed } from '@/lib/closed-conversation'

/**
 * The signed-in member, from the session and nowhere else. This used to fall
 * back to the literal id 'user123', so an unauthenticated caller acted as that
 * id. Looked up by email, as request-review does.
 */
async function sessionUser(): Promise<{ id: string; subjectId: string | null } | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  return prisma.user.findUnique({ where: { email }, select: { id: true, subjectId: true } })
}

// PATCH /api/chatrestore/plan/[dayId]
// body: { action: 'complete' | 'skip' | 'reopen', reflection?: string }
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ dayId: string }> }) {
  try {
    const { dayId } = await ctx.params
    const user = await sessionUser()
    if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })
    // Before the day lookup: while counseling is closed every day id gets the
    // same answer, and the response -- which echoes the member's reflection --
    // is never sent.
    const refusal = await refuseIfCounselingClosed(user, 'PATCH /api/chatrestore/plan/[dayId]')
    if (refusal) return NextResponse.json(refusal.body, { status: refusal.status })
    const userId = user.id
    const body = await req.json().catch(() => ({}))
    const action = String(body?.action ?? 'complete')
    const reflection = typeof body?.reflection === 'string' ? body.reflection.slice(0, 4000) : undefined

    // Ownership check: day → plan → caseProfile → userId
    const day = await prisma.planDay.findUnique({
      where: { id: dayId },
      include: { plan: { include: { caseProfile: true } } },
    })
    // Someone else's day answers exactly as a missing one does. A 403 here
    // told the caller the id was real, i.e. that another member has a plan.
    if (!day || day.plan.caseProfile.userId !== userId) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 })
    }

    const data: Record<string, unknown> = {}
    if (reflection !== undefined) data.userReflection = reflection
    if (action === 'complete') {
      data.completedAt = new Date()
      data.skippedAt = null
    } else if (action === 'skip') {
      data.skippedAt = new Date()
      data.completedAt = null
    } else if (action === 'reopen') {
      data.completedAt = null
      data.skippedAt = null
    } else {
      return NextResponse.json({ error: 'invalid_action' }, { status: 400 })
    }

    const updated = await prisma.planDay.update({ where: { id: dayId }, data })

    // If all 7 days are complete, mark plan as COMPLETED
    const remaining = await prisma.planDay.count({
      where: { planId: day.planId, completedAt: null, skippedAt: null },
    })
    const isFinalDay = remaining === 0 && action === 'complete'
    if (remaining === 0) {
      await prisma.restorationPlan.update({
        where: { id: day.planId },
        data: { status: 'COMPLETED', completedAt: new Date() },
      })
    }

    // Fire-and-forget gamification: XP + streak + badges. Never blocks the response.
    if (action === 'complete') {
      recordPlanDayComplete(userId, dayId, day.dayNumber === 1, isFinalDay).catch((e) =>
        console.error('[plan/day PATCH -> gamification]', e)
      )
    }

    return NextResponse.json({ ok: true, day: updated })
  } catch (err) {
    console.error('[plan/day PATCH]', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}
