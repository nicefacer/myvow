import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { approveReview, rejectReview } from '@/lib/courses/completion'

const bodySchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE'), note: z.string().max(1000).optional() }),
  // A rejection must say something the couple can act on, so the note is
  // required and has a floor.
  z.object({ decision: z.literal('REJECT'), note: z.string().min(10).max(1000) }),
])

export async function POST(req: Request, { params }: { params: Promise<{ reviewId: string }> }) {
  const { reviewId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'A rejection needs a reason the couple can act on.' },
      { status: 400 }
    )
  }

  try {
    if (parsed.data.decision === 'APPROVE') {
      const { certificateToken } = await approveReview({
        reviewId,
        reviewerUserId: user.id,
        note: parsed.data.note,
      })
      return NextResponse.json({ ok: true, certificateToken })
    }
    await rejectReview({ reviewId, reviewerUserId: user.id, note: parsed.data.note })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[certificate] review decision failed', err)
    return NextResponse.json({ error: 'Could not record that decision.' }, { status: 500 })
  }
}
