import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { recordPlanDayComplete } from '@/lib/gamification'

async function resolveUserId(): Promise<string> {
  const session = await getServerSession(authOptions)
  if (session?.user) return (session.user as any).id
  return 'user123'
}

// PATCH /api/chatrestore/plan/[dayId]
// body: { action: 'complete' | 'skip' | 'reopen', reflection?: string }
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ dayId: string }> }) {
  try {
    const { dayId } = await ctx.params
    const userId = await resolveUserId()
    const body = await req.json().catch(() => ({}))
    const action = String(body?.action ?? 'complete')
    const reflection = typeof body?.reflection === 'string' ? body.reflection.slice(0, 4000) : undefined

    // Ownership check: day → plan → caseProfile → userId
    const day = await prisma.planDay.findUnique({
      where: { id: dayId },
      include: { plan: { include: { caseProfile: true } } },
    })
    if (!day) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    if (day.plan.caseProfile.userId !== userId) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 })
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
