/**
 * Running an NPI check against a clinical provider and recording the result.
 *
 * This is what turns "we verify the credential" from a claim into a row an
 * admin can read: it takes a counselor who has a ClinicalExtension, checks the
 * NPI on that extension against the national registry (see ./npi), and writes
 * the verdict, the detail and the date onto the extension. It decides nothing
 * -- an admin still makes the listing call -- but the admin now decides against
 * a real registry result instead of against the applicant's own say-so.
 *
 * It never lists or approves anyone. A 'verified' verdict does not set
 * isApproved; that stays a human action, because a registry match is not the
 * same as a fit-to-list judgement and NPPES does not report board standing.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { verifyNpi, type FetchLike, type NpiResult } from './npi'

export type ClinicalVerificationOutcome =
  | { ok: true; result: NpiResult }
  | { ok: false; reason: 'no_counselor' | 'no_clinical_extension' | 'no_licensed_state' }

/**
 * Verifies one counselor's NPI and records it on their ClinicalExtension.
 *
 * The expected surname comes from the Counselor row and the expected state from
 * the extension -- the two facts the platform already holds about who this
 * provider claims to be -- so the check compares the registry against our own
 * record, not against a value the caller passes in.
 */
export async function verifyClinicalNpi(
  counselorId: string,
  deps: { fetch?: FetchLike; now?: () => Date } = {}
): Promise<ClinicalVerificationOutcome> {
  const counselor = await prisma.counselor.findUnique({
    where: { id: counselorId },
    select: {
      lastName: true,
      clinicalExtension: {
        select: { id: true, npiNumber: true, licenseState: true },
      },
    },
  })

  if (!counselor) return { ok: false, reason: 'no_counselor' }
  const ext = counselor.clinicalExtension
  if (!ext) return { ok: false, reason: 'no_clinical_extension' }
  // licenseState is nullable on the extension; without it there is nothing to
  // check the registry's licensed states against, so the check cannot run.
  if (!ext.licenseState) return { ok: false, reason: 'no_licensed_state' }

  const result = await verifyNpi(
    {
      npi: ext.npiNumber,
      expectedLastName: counselor.lastName,
      expectedState: ext.licenseState,
    },
    deps
  )

  await prisma.clinicalExtension.update({
    where: { id: ext.id },
    data: {
      npiVerificationStatus: result.verdict,
      npiVerificationDetail: result.detail,
      // An 'error' verdict means we could not check, so it must NOT advance the
      // last-verified date -- that date is a promise that a check succeeded on
      // it, and a failed reach would silently make a stale record look fresh.
      ...(result.verdict === 'error' ? {} : { lastVerificationDate: result.checkedAt }),
    },
  })

  return { ok: true, result }
}
