import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'
import { scoreObjective, hasPassed } from '@/lib/courses/scoring'
import { mintCertificateToken, hashCertificate } from '@/lib/courses/certificates'
import { recordTrainingCompletion } from '@/lib/training/records'
import { runDraftAssessment } from '@/lib/courses/draft-assessment'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { recordMarriageMilestone, milestoneKindForCourse } from '@/lib/marriage-milestones'


/**
 * Submits a finished course for review.
 *
 * Scores deterministically and opens a review. No certificate is created here
 * -- that requires a named human, which is the whole point of the gate.
 */
export async function requestCompletion(
  enrollmentId: string
): Promise<{ reviewId: string; scoreBps: number; passed: boolean }> {
  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true,
      status: true,
      purchaserSubjectId: true,
      partnerSubjectId: true,
      course: {
        select: {
          title: true,
          passMarkBps: true,
          modules: { select: { questions: true } },
        },
      },
      answers: {
        select: { questionId: true, isCorrect: true, encryptedFreeText: true },
      },
    },
  })
  if (!enrollment) throw new Error(`Unknown enrollment ${enrollmentId}`)
  if (enrollment.status === 'PENDING_PAYMENT') throw new Error('This course is not paid for yet.')

  const questions = enrollment.course.modules.flatMap((m) =>
    m.questions.map((q) => ({ id: q.id, kind: q.kind, points: q.points }))
  )
  const { scoreBps } = scoreObjective(questions, enrollment.answers)
  const passed = hasPassed(scoreBps, enrollment.course.passMarkBps)

  // Reflection answers only, paired with their prompts. The model never sees
  // the objective score, so its draft cannot read as a verdict.
  const kindById = new Map(questions.map((q) => [q.id, q.kind]))
  const promptById = new Map(
    enrollment.course.modules.flatMap((m) => m.questions.map((q) => [q.id, q.prompt] as const))
  )
  const reflections = enrollment.answers
    .filter((a) => kindById.get(a.questionId) === 'REFLECTION' && a.encryptedFreeText)
    .map((a) => ({
      prompt: promptById.get(a.questionId) ?? '',
      answer: decryptFromBytes(Buffer.from(a.encryptedFreeText as Uint8Array)),
    }))

  const draft = await runDraftAssessment({
    courseTitle: enrollment.course.title,
    reflections,
  })

  const review = await prisma.certificateReview.upsert({
    where: { enrollmentId },
    create: {
      enrollmentId,
      objectiveScoreBps: scoreBps,
      encryptedAiDraft: draft ? encryptToBytes(draft.draft) : null,
      aiModelVersion: draft?.modelVersion ?? null,
      keyVersion: PHI_KEY_VERSION,
    },
    update: {
      objectiveScoreBps: scoreBps,
      encryptedAiDraft: draft ? encryptToBytes(draft.draft) : null,
      aiModelVersion: draft?.modelVersion ?? null,
    },
    select: { id: true },
  })

  await prisma.courseEnrollment.update({
    where: { id: enrollmentId },
    data: { status: 'COMPLETED', completedAt: new Date() },
  })

  // The couple-level record, alongside the module-level one CourseProgress
  // already holds. Only on a pass: reaching the end of a course you did not
  // pass is not a milestone. Never throws, so the ledger cannot fail the
  // completion it is describing.
  if (passed) {
    await recordMarriageMilestone({
      subjectId: enrollment.purchaserSubjectId,
      partnerSubjectId: enrollment.partnerSubjectId,
      kind: milestoneKindForCourse(enrollment.course.title),
      label: `Completed ${enrollment.course.title}`,
      sourceType: 'CourseEnrollment',
      sourceId: enrollmentId,
    })
  }

  return { reviewId: review.id, scoreBps, passed }
}

/**
 * Approves a review and mints the certificate.
 *
 * The only path by which a Certificate row comes into existence.
 */
export async function approveReview(input: {
  reviewId: string
  reviewerUserId: string
  note?: string
}): Promise<{ certificateToken: string }> {
  const review = await prisma.certificateReview.findUnique({
    where: { id: input.reviewId },
    select: {
      id: true,
      status: true,
      enrollmentId: true,
      enrollment: {
        select: {
          completedAt: true,
          purchaserSubjectId: true,
          partnerSubjectId: true,
          course: { select: { id: true, title: true, audience: true } },
        },
      },
    },
  })
  if (!review) throw new Error(`Unknown review ${input.reviewId}`)
  if (review.status !== 'PENDING') throw new Error('That review has already been decided.')

  const names = await recipientNamesFor(review.enrollment)
  const completedOn = review.enrollment.completedAt ?? new Date()
  const face = {
    recipientNames: names,
    courseTitle: review.enrollment.course.title,
    completedOn: completedOn.toISOString().slice(0, 10),
  }

  const token = mintCertificateToken()

  await prisma.$transaction(async (tx) => {
    await tx.certificateReview.update({
      where: { id: review.id },
      data: {
        status: 'APPROVED',
        reviewedByUserId: input.reviewerUserId,
        reviewNote: input.note ?? null,
        reviewedAt: new Date(),
      },
    })
    await tx.certificate.create({
      data: {
        enrollmentId: review.enrollmentId,
        token,
        contentHash: hashCertificate(face),
        recipientNames: face.recipientNames,
        courseTitle: face.courseTitle,
        completedOn,
      },
    })
  })

  // A provider completion also lands on the counselor's professional record,
  // which is what earns the public badge. Client courses have no such record.
  if (review.enrollment.course.audience === 'PROVIDER') {
    const learner = await prisma.user.findFirst({
      where: { subjectId: review.enrollment.purchaserSubjectId },
      select: { id: true },
    })
    const counselor = learner
      ? await prisma.counselor.findUnique({ where: { userId: learner.id }, select: { id: true } })
      : null

    if (counselor) {
      const certificate = await prisma.certificate.findUnique({
        where: { enrollmentId: review.enrollmentId },
        select: { id: true },
      })
      await recordTrainingCompletion({
        counselorId: counselor.id,
        courseId: review.enrollment.course.id,
        enrollmentId: review.enrollmentId,
        certificateId: certificate?.id ?? null,
        completedAt: completedOn,
      })
    }
  }

  return { certificateToken: token }
}

export async function rejectReview(input: {
  reviewId: string
  reviewerUserId: string
  note: string
}): Promise<void> {
  const review = await prisma.certificateReview.findUnique({
    where: { id: input.reviewId },
    select: { id: true, status: true },
  })
  if (!review) throw new Error(`Unknown review ${input.reviewId}`)
  if (review.status !== 'PENDING') throw new Error('That review has already been decided.')

  await prisma.certificateReview.update({
    where: { id: review.id },
    data: {
      status: 'REJECTED',
      reviewedByUserId: input.reviewerUserId,
      // The note is shown to the couple, so they know what to redo.
      reviewNote: input.note,
      reviewedAt: new Date(),
    },
  })
}

/**
 * The names printed on the certificate.
 *
 * Resolved from the user records through the subject tokens, which is the one
 * place a real name is allowed to surface -- the document is meaningless
 * without it. A partner who never accepted is simply not named.
 */
async function recipientNamesFor(enrollment: {
  purchaserSubjectId: string
  partnerSubjectId: string | null
}): Promise<string> {
  const subjectIds = [enrollment.purchaserSubjectId, enrollment.partnerSubjectId].filter(
    (s): s is string => s !== null
  )
  // Resolve ids from the pseudonyms, then read names through the sealed
  // identity record rather than off User -- so this survives the plaintext
  // drop. A certificate holder's own name on their own certificate, so a
  // straight resolve, not a reveal.
  const users = await prisma.user.findMany({
    where: { subjectId: { in: subjectIds } },
    select: { id: true },
  })
  const identities = await getIdentities(users.map((u) => u.id))
  const names = [...identities.values()]
    .map((i) => [i.firstName, i.lastName].filter(Boolean).join(' ').trim())
    .filter((n) => n.length > 0)
  return names.length > 0 ? names.join(' & ') : 'Certificate holder'
}
