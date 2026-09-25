import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'

/**
 * The only sanctioned way to open a CovenantCaseProfile.
 *
 * A case profile is a health record: 18 assessment fields covering infidelity,
 * safety concerns, finances, children and separation status. It used to be
 * created as a side effect of the first message anyone sent to the assistant,
 * which meant coaches and administrators silently acquired marriage case files
 * — sometimes populated with a client's facts rather than their own.
 *
 * Creating one now requires an explicit, deliberate act by the person the
 * record is about. `openCaseProfile` is that act; everything else reads.
 */

/**
 * Reads a case profile. Never creates one.
 *
 * covenant_case_profiles is a Phase-1 RLS table (Slice 7); this function's
 * whole contract -- opened only by the person it is about -- is exactly the
 * "one user's own data" case withRls exists for, so it always reads through
 * the restricted app role rather than the elevated one.
 */
export function getCaseProfile(userId: string) {
  return withRls(userId, 'MEMBER', (tx) => tx.covenantCaseProfile.findUnique({ where: { userId } }))
}

/**
 * Opens a case profile for someone who has affirmatively asked for one — by
 * starting a pathway, requesting a restoration plan, or accepting the clinical
 * record notice. Idempotent.
 *
 * The proxy token is copied from the user so the clinical content can later be
 * reviewed or exported without identity; the database rejects a mismatch.
 */
export async function openCaseProfile(
  userId: string,
  data: Omit<Prisma.CovenantCaseProfileUncheckedCreateInput, 'userId'> = {}
) {
  const existing = await withRls(userId, 'MEMBER', (tx) =>
    tx.covenantCaseProfile.findUnique({ where: { userId } })
  )
  if (existing) return existing

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { subjectId: true },
  })
  if (!user) throw new Error(`Cannot open a case profile for unknown user ${userId}`)

  return withRls(userId, 'MEMBER', (tx) =>
    tx.covenantCaseProfile.create({
      data: {
        userId,
        subjectId: user.subjectId,
        consentAcknowledgedAt: new Date(),
        // PERSONAL_SUPPORT is the only value the database accepts here; a
        // provider-workbench or business thread cannot reach this function.
        originContextClass: 'PERSONAL_SUPPORT',
        assessmentData: {},
        ...data,
      },
    })
  )
}
