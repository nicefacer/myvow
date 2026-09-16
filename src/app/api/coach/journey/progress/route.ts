import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { sessionCoachUser } from '@/lib/coach-profile'

/**
 * XP for completing a journey module. Fixed here: the page sent `xpEarned`
 * and the route used to award whatever number arrived.
 */
const MODULE_XP = 50

const bodySchema = z.object({
  moduleId: z.string().trim().min(1).max(64),
})

/**
 * Records a completed journey module for the signed-in coach profile.
 *
 * This used to act as the literal id 'dummy-user-id' for every caller, with no
 * session check, and to report success when the write failed. The profile now
 * comes from the session only, and a failed write is a failure.
 */
export async function POST(req: Request) {
  const coachUser = await sessionCoachUser()
  if (!coachUser) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Module ID is required' }, { status: 400 })
  }

  try {
    const updated = await prisma.coachUser.update({
      where: { id: coachUser.id },
      data: { xp: { increment: MODULE_XP } },
      select: { xp: true },
    })
    return NextResponse.json({ success: true, xpEarned: MODULE_XP, xp: updated.xp }, { status: 200 })
  } catch (error) {
    console.error('Progress update error:', error)
    return NextResponse.json({ error: 'Failed to update progress' }, { status: 500 })
  }
}
