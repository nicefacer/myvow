import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { requestCompletion } from '@/lib/courses/completion'

export async function POST(
  req: Request,
  { params }: { params: Promise<{ enrollmentId: string }> }
) {
  const { enrollmentId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: { purchaserSubjectId: true, partnerSubjectId: true },
  })
  if (!enrollment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  const enrolled =
    user?.subjectId === enrollment.purchaserSubjectId ||
    (enrollment.partnerSubjectId !== null && user?.subjectId === enrollment.partnerSubjectId)
  if (!enrolled) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const result = await requestCompletion(enrollmentId)
    // No certificate yet, deliberately. The couple sees "awaiting review"
    // rather than a broken download link.
    return NextResponse.json({ ...result, certificate: null, awaitingReview: true })
  } catch (err) {
    console.error('[course] completion failed', err)
    return NextResponse.json({ error: 'Could not submit this course.' }, { status: 500 })
  }
}
