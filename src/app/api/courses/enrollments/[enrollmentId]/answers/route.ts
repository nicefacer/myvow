import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { canAccessProviderCourse } from '@/lib/training/records'

const bodySchema = z.object({
  questionId: z.string().uuid(),
  selectedOptionIndex: z.number().int().min(0).max(20).optional(),
  freeText: z.string().max(4000).optional(),
})

export async function POST(
  req: Request,
  { params }: { params: Promise<{ enrollmentId: string }> }
) {
  const { enrollmentId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true,
      status: true,
      purchaserSubjectId: true,
      partnerSubjectId: true,
      course: { select: { audience: true } },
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

  // A provider course opens on either route: an active subscription, or this
  // paid enrollment. The enrollment being ACTIVE already proves the second, so
  // only the first needs looking up.
  if (enrollment.course.audience === 'PROVIDER') {
    const me = await prisma.user.findFirst({
      where: { subjectId: user.subjectId },
      select: { id: true },
    })
    const counselor = me
      ? await prisma.counselor.findUnique({ where: { userId: me.id }, select: { id: true } })
      : null
    const subscription = counselor
      ? await prisma.trainingSubscription.findFirst({
          where: { counselorId: counselor.id, status: 'ACTIVE' },
          select: { id: true },
        })
      : null

    if (
      !canAccessProviderCourse({
        hasActiveSubscription: subscription !== null,
        hasPaidEnrollment: enrollment.status === 'ACTIVE',
      })
    ) {
      return NextResponse.json(
        { error: 'This training needs an active subscription or a purchase.' },
        { status: 403 }
      )
    }
  }

  const question = await prisma.courseQuestion.findUnique({
    where: { id: parsed.data.questionId },
    select: { id: true, kind: true, correctOptionIndex: true, points: true },
  })
  if (!question) return NextResponse.json({ error: 'Unknown question' }, { status: 404 })

  // Marking happens here, against the stored key -- never on the client, and
  // never by the model. Reflection answers are not marked at all.
  const isObjective = question.kind === 'OBJECTIVE'
  const isCorrect = isObjective
    ? parsed.data.selectedOptionIndex === question.correctOptionIndex
    : null
  const pointsAwarded = isObjective && isCorrect ? question.points : 0

  await prisma.courseAnswer.upsert({
    where: {
      enrollmentId_subjectId_questionId: {
        enrollmentId,
        subjectId: user.subjectId,
        questionId: question.id,
      },
    },
    create: {
      enrollmentId,
      subjectId: user.subjectId,
      questionId: question.id,
      selectedOptionIndex: parsed.data.selectedOptionIndex ?? null,
      encryptedFreeText: parsed.data.freeText ? encryptToBytes(parsed.data.freeText) : null,
      keyVersion: PHI_KEY_VERSION,
      isCorrect,
      pointsAwarded,
    },
    update: {
      selectedOptionIndex: parsed.data.selectedOptionIndex ?? null,
      encryptedFreeText: parsed.data.freeText ? encryptToBytes(parsed.data.freeText) : null,
      isCorrect,
      pointsAwarded,
    },
  })

  // The right answer is never returned, so this endpoint cannot be used to
  // enumerate the key.
  return NextResponse.json({ recorded: true, ...(isObjective ? { isCorrect } : {}) })
}
