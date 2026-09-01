import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

/**
 * Records that this person finished this module.
 *
 * One row per person per module: in a couple-tier enrollment each partner
 * moves through the course at their own pace, and collapsing that into a
 * single progress marker would tell one of them they had finished work they
 * had not done.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ enrollmentId: string; moduleId: string }> }
) {
  const { enrollmentId, moduleId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true,
      status: true,
      courseId: true,
      purchaserSubjectId: true,
      partnerSubjectId: true,
    },
  })
  if (!enrollment) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (enrollment.status === 'PENDING_PAYMENT') {
    return NextResponse.json({ error: 'This course is not paid for yet.' }, { status: 409 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  const enrolled =
    user?.subjectId === enrollment.purchaserSubjectId ||
    (enrollment.partnerSubjectId !== null && user?.subjectId === enrollment.partnerSubjectId)
  if (!enrolled || !user?.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // The module has to belong to the course that was bought.
  const courseModule = await prisma.courseModule.findFirst({
    where: { id: moduleId, courseId: enrollment.courseId },
    select: { id: true },
  })
  if (!courseModule) return NextResponse.json({ error: 'Unknown module' }, { status: 404 })

  await prisma.courseProgress.upsert({
    where: {
      enrollmentId_subjectId_moduleId: {
        enrollmentId,
        subjectId: user.subjectId,
        moduleId,
      },
    },
    create: { enrollmentId, subjectId: user.subjectId, moduleId },
    // Re-marking is a no-op rather than an error: a client that retries must
    // not see a failure for work already done.
    update: {},
  })

  const [completed, total] = await Promise.all([
    prisma.courseProgress.count({ where: { enrollmentId, subjectId: user.subjectId } }),
    prisma.courseModule.count({ where: { courseId: enrollment.courseId } }),
  ])

  return NextResponse.json({ completed, total })
}
