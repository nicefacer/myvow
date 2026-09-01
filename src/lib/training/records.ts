import { PrismaClient } from '@prisma/client'
import { credentialLabel, expiresAtFrom } from '@/lib/training/credential'

const prisma = new PrismaClient()

export interface BadgeRecord {
  expiresAt: Date | null
}

/**
 * Whether a counselor's training badge is current.
 *
 * A lapsed badge hides the badge and nothing else -- listing, bookability and
 * existing bookings are untouched. Training is a mark of currency, not a
 * licence, and MyVow is not anybody's licensing board.
 */
export function hasCurrentBadge(records: BadgeRecord[], now: Date): boolean {
  return records.some((r) => r.expiresAt === null || r.expiresAt > now)
}

/**
 * Whether a counselor may open a provider course.
 *
 * Either route grants it. Written as an explicit predicate rather than an
 * inline `||` so the "neither" case is a tested branch rather than a
 * fallthrough somebody can invert by accident.
 */
export function canAccessProviderCourse(input: {
  hasActiveSubscription: boolean
  hasPaidEnrollment: boolean
}): boolean {
  return input.hasActiveSubscription || input.hasPaidEnrollment
}

/**
 * Writes the completion onto the counselor's professional record.
 *
 * Snapshots the accreditation state as it stands right now. It is never
 * recomputed afterwards: gaining accreditation next year must not
 * retroactively accredit this completion, because that would be a false
 * statement about a named person's credentials.
 */
export async function recordTrainingCompletion(input: {
  counselorId: string
  courseId: string
  enrollmentId: string
  certificateId: string | null
  completedAt: Date
}): Promise<string> {
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: {
      audience: true,
      accreditingBody: true,
      accreditationProviderNumber: true,
      contactHours: true,
      validityMonths: true,
    },
  })
  if (!course) throw new Error(`Unknown course ${input.courseId}`)
  if (course.audience !== 'PROVIDER') {
    throw new Error('Only a provider course produces a training record.')
  }

  const label = credentialLabel(course)

  const record = await prisma.counselorTrainingRecord.upsert({
    where: { enrollmentId: input.enrollmentId },
    create: {
      counselorId: input.counselorId,
      courseId: input.courseId,
      enrollmentId: input.enrollmentId,
      certificateId: input.certificateId,
      completedAt: input.completedAt,
      expiresAt: expiresAtFrom(input.completedAt, course.validityMonths),
      contactHoursAtCompletion: course.contactHours,
      accreditingBodyAtCompletion: course.accreditingBody,
      accreditationNumberAtCompletion: course.accreditationProviderNumber,
      credentialLabelAtCompletion: label,
    },
    // Re-running completion attaches the certificate but never rewrites the
    // snapshot -- that is the whole point of taking one.
    update: { certificateId: input.certificateId },
    select: { id: true },
  })

  return record.id
}
