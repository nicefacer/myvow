import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { chatGateStatus } from '@/lib/ai-gate'
import { rateLimit } from '@/lib/rate-limit'
import {
  loadRecommendableCoaches,
  pickRecommendations,
  DEFAULT_RECOMMENDATION_COUNT,
} from '@/lib/coach-recommendations'

const MAX_COUNT = 10

/**
 * The counselor offer, accepted.
 *
 * Behind the same gate as the chat itself: this is the escalation path out of
 * automated triage, and the disclosure that explains what a clinical therapist
 * and a pastoral coach each are must have been read before anyone is pointed
 * at one.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  const user = email
    ? await prisma.user.findUnique({ where: { email }, select: { subjectId: true } })
    : null

  const gate = await chatGateStatus(user?.subjectId ?? null)
  if (!gate.ok) return NextResponse.json({ error: 'Not permitted.', code: gate.code }, { status: gate.status })

  const limited = rateLimit({ key: `recommend:${user!.subjectId}`, limit: 20, windowMs: 60_000 })
  if (!limited.success)
    return NextResponse.json({ error: 'Give it a moment.' }, { status: 429 })

  const body = await req.json().catch(() => ({}))
  const requested = Number(body?.count)
  const count =
    Number.isFinite(requested) && requested > 0
      ? Math.min(Math.floor(requested), MAX_COUNT)
      : DEFAULT_RECOMMENDATION_COUNT

  const coaches = await loadRecommendableCoaches()
  const picked = pickRecommendations(coaches, count)

  // Only what a card needs. Nothing here identifies the member asking.
  return NextResponse.json({
    counselors: picked.map((c) => ({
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
