import { NextResponse } from 'next/server'
import { z } from 'zod'
import { rateLimit } from '@/lib/rate-limit'
import { currentTestimonialUserId } from '@/lib/testimonials/route-user'
import { inviteFriend } from '@/lib/testimonials/live-sessions'

const bodySchema = z.object({ userId: z.string().min(1).max(100) })

/**
 * POST { userId } invites one of the host's friends to watch. The response is
 * ALWAYS { ok: true } once the caller is signed in and under the rate limit:
 * not-the-host, not-a-friend, blocked, unknown user and malformed body are all
 * indistinguishable, so the endpoint is not an oracle.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await currentTestimonialUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const rl = rateLimit({ key: `testimonial-invite:${userId}`, limit: 20, windowMs: 60_000 })
  if (!rl.success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (parsed.success) {
    try {
      await inviteFriend(id, userId, parsed.data.userId)
    } catch {
      console.warn('[testimonials] invite failed')
    }
  }
  return NextResponse.json({ ok: true })
}
