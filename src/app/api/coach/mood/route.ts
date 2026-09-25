import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { sessionCoachUser } from '@/lib/coach-profile'

/** XP for one check-in. Server-side, so a caller cannot award itself more. */
const MOOD_XP = 10

const bodySchema = z.object({
  mood: z.string().trim().min(1).max(32),
  note: z.string().trim().max(2000).optional(),
})

/**
 * Logs a mood check-in for the signed-in coach profile.
 *
 * This used to fall back to the literal id 'dummy-user-id' when there was no
 * session, and to return success even when the write failed "for UI testing".
 * An unauthenticated caller got a 201, and a real member whose write failed
 * was told it had been saved. Now the profile comes from the session only,
 * and a failed write is a failure.
 */
export async function POST(req: Request) {
  const coachUser = await sessionCoachUser()
  if (!coachUser) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Mood is required' }, { status: 400 })
  }

  try {
    // One transaction, so the XP is never awarded for a log that was not kept.
    const [moodLog] = await prisma.$transaction([
      prisma.moodLog.create({
        data: { userId: coachUser.id, mood: parsed.data.mood, note: parsed.data.note || null },
      }),
      prisma.coachUser.update({
        where: { id: coachUser.id },
        data: { xp: { increment: MOOD_XP } },
      }),
    ])
    return NextResponse.json({ success: true, moodLog }, { status: 201 })
  } catch (error) {
    console.error('Mood log error:', error)
    return NextResponse.json({ error: 'Failed to log mood' }, { status: 500 })
  }
}
