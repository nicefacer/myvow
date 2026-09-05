import { prisma } from '@/lib/prisma'
import type { MarriageMilestoneKind } from '@prisma/client'

/**
 * Division 1's milestone ledger.
 *
 * Records what a couple has reached, at the level they would recognise --
 * "finished the restoration track" rather than "ticked module 7". The
 * module-level detail already lives in CourseProgress; this points back at it
 * rather than restating it.
 */

/** Classifies a course by its title, so the ledger reads in plain language. */
export function milestoneKindForCourse(courseTitle: string): MarriageMilestoneKind {
  const t = courseTitle.toLowerCase()
  if (t.includes('premarital') || t.includes('pre-marital')) return 'PREMARITAL_COURSE_COMPLETED'
  if (t.includes('restoration')) return 'RESTORATION_COURSE_COMPLETED'
  return 'CUSTOM'
}

export interface MilestoneInput {
  subjectId: string
  partnerSubjectId?: string | null
  kind: MarriageMilestoneKind
  label: string
  sourceType?: string
  sourceId?: string
}

/**
 * Writes one milestone.
 *
 * Never throws. A ledger entry is a record of something that already happened,
 * so failing to write it must not fail the completion, the payment or the
 * certificate that caused it. The unique index makes a retry a no-op rather
 * than a second achievement.
 */
export async function recordMarriageMilestone(input: MilestoneInput): Promise<void> {
  try {
    await prisma.marriageMilestone.create({
      data: {
        subjectId: input.subjectId,
        partnerSubjectId: input.partnerSubjectId ?? null,
        kind: input.kind,
        label: input.label,
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
      },
    })
  } catch (err) {
    const duplicate =
      err instanceof Error &&
      (err.message.includes('Unique constraint') || (err as { code?: string }).code === 'P2002')
    if (!duplicate) console.error('[milestones] could not record milestone', err)
  }
}
