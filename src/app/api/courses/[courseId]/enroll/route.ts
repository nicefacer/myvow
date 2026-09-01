import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createEnrollment } from '@/lib/courses/enrollment'

const bodySchema = z.object({
  tier: z.enum(['SINGLE', 'COUPLE']),
  discountCode: z.string().max(40).optional(),
})

export async function POST(req: Request, { params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { enrollmentId, checkoutUrl } = await createEnrollment({
      courseId,
      purchaserSubjectId: user.subjectId,
      tier: parsed.data.tier,
      clientEmail: session.user.email,
      discountCode: parsed.data.discountCode ?? null,
      successUrl: `${baseUrl}/courses/enrolled?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${baseUrl}/courses`,
    })
    return NextResponse.json({ enrollmentId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[course] enrollment failed', err)
    return NextResponse.json({ error: 'Could not start this enrollment.' }, { status: 500 })
  }
}
