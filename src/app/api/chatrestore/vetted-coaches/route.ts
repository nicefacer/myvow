import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { chatGateStatus } from '@/lib/ai-gate'
import { rateLimit } from '@/lib/rate-limit'
import { loadVettedCoaches, pickVettedCoaches, DEFAULT_HANDOFF_COUNT } from '@/lib/coach-recommendations'

const MAX_COUNT = 5

/**
 * The severe-escalation coach handoff list (Slice 3 chatrestore spec):
 * vetted, high-ranking, active coaches only -- a narrower, ranked list than
 * /api/chatrestore/recommend-counselors' fairness-weighted rotation, shown
 * when the chat pipeline has flagged a severe crisis and offers a
 * coach-handoff alongside SOS resources.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  const user = email
    ? await prisma.user.findUnique({ where: { email }, select: { subjectId: true } })
    : null

  const gate = await chatGateStatus(user?.subjectId ?? null)
  if (!gate.ok) return NextResponse.json({ error: 'Not permitted.', code: gate.code }, { status: gate.status })

  const limited = rateLimit({ key: `vetted-coaches:${user!.subjectId}`, limit: 20, windowMs: 60_000 })
  if (!limited.success) return NextResponse.json({ error: 'Give it a moment.' }, { status: 429 })

  const body = await req.json().catch(() => ({}))
  const requested = Number(body?.count)
  const count =
    Number.isFinite(requested) && requested > 0
      ? Math.min(Math.floor(requested), MAX_COUNT)
      : DEFAULT_HANDOFF_COUNT

  const coaches = await loadVettedCoaches()
  const picked = pickVettedCoaches(coaches, count)

  return NextResponse.json({
    coaches: picked.map((c) => ({
      handle: c.handle,
      displayName: c.displayName,
      title: c.title,
      avatar: c.avatar,
      specialties: c.specialties.slice(0, 4),
      ratingAverage: c.ratingAverage,
      ratingCount: c.ratingCount,
    })),
  })
}
