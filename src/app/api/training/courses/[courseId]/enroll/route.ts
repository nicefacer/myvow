import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createEnrollment } from '@/lib/courses/enrollment'

const bodySchema = z.object({ discountCode: z.string().max(40).optional() })

export async function POST(req: Request, { params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  // Training is for counselors. A member buying it would earn a professional
  // badge they have no standing to hold.
  const counselor = await prisma.counselor.findUnique({
    where: { userId: user.id },
    select: { id: true },
  })
  if (!counselor) {
    return NextResponse.json(
      { error: 'Training is available to counselors on the platform.' },
      { status: 403 }
    )
  }

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, audience: true, isPublished: true },
  })
  if (!course || !course.isPublished || course.audience !== 'PROVIDER') {
    return NextResponse.json({ error: 'Unknown training course' }, { status: 404 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { enrollmentId, checkoutUrl } = await createEnrollment({
      courseId: course.id,
      purchaserSubjectId: user.subjectId,
      // A provider course has no couple tier.
      tier: 'SINGLE',
      clientEmail: session.user.email,
      discountCode: parsed.data.discountCode ?? null,
      successUrl: `${baseUrl}/coach/provider-dashboard/training?enrolled=1`,
      cancelUrl: `${baseUrl}/coach/provider-dashboard/training`,
    })
    return NextResponse.json({ enrollmentId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[training] enrollment failed', err)
    return NextResponse.json({ error: 'Could not start this enrollment.' }, { status: 500 })
  }
}
