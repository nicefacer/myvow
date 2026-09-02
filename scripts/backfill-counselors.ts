/**
 * Backfill: give every coach listing a row in the counselors registry.
 *
 *   npm run counselors:backfill          # write
 *   npm run counselors:backfill -- --dry # report only
 *
 * Deliberately conservative about provider_type.
 *
 * Classifying a pastoral coach as a clinical therapist would assert state
 * licensure and malpractice cover that may not exist; classifying a licensed
 * therapist as pastoral would strip a client of protections they are owed.
 * Either direction is a misrepresentation, so this script only classifies where
 * the evidence is unambiguous and reports everything else for a human to
 * decide. It never guesses.
 *
 * Evidence used, in order:
 *   1. An APPROVED CoachApplication with a licence number and a state    -> CLINICAL_THERAPIST
 *   2. An APPROVED CoachApplication with ordination/theology and no licence -> PASTORAL_COACH
 *   3. Anything else -> reported, not created
 *
 * Registry rows are created unapproved (`isApproved = false`) whatever the
 * listing said. Approval is a credentialing decision and has to be made against
 * the new extension tables, not inherited from a marketing flag.
 */
import './load-env'
import { PrismaClient, type ProviderType } from '@prisma/client'

const prisma = new PrismaClient()
const dryRun = process.argv.includes('--dry')

export type Verdict =
  | { kind: 'classified'; providerType: ProviderType; why: string }
  | { kind: 'unclear'; why: string }

export function classify(app: {
  licenseNumber: string | null
  licenseState: string | null
  designation: string | null
  theologyFramework: string | null
  credentials: string | null
} | null): Verdict {
  if (!app) return { kind: 'unclear', why: 'no approved application on file' }

  const hasLicence = Boolean(app.licenseNumber?.trim() && app.licenseState?.trim())
  if (hasLicence) {
    return {
      kind: 'classified',
      providerType: 'CLINICAL_THERAPIST',
      why: `licence ${app.licenseNumber} in ${app.licenseState}`,
    }
  }

  const pastoralSignal = [app.theologyFramework, app.credentials, app.designation]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const ordained = /ordain|pastor|minist|m\.?div|theolog|acbc|chaplain/.test(pastoralSignal)
  if (ordained) {
    return {
      kind: 'classified',
      providerType: 'PASTORAL_COACH',
      why: 'ordination/theology evidence, no state licence',
    }
  }

  return { kind: 'unclear', why: 'no licence and no ordination evidence' }
}

async function main() {
  const profiles = await prisma.coachProfile.findMany({
    where: { counselorId: null },
    select: {
      id: true,
      handle: true,
      displayName: true,
      startingRate: true,
      userId: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  })

  console.log(`${dryRun ? '[dry run] ' : ''}coach listings without a registry row: ${profiles.length}`)

  let created = 0
  const unclear: string[] = []

  for (const p of profiles) {
    const app = await prisma.coachApplication.findFirst({
      where: { userId: p.userId, status: 'APPROVED' },
      orderBy: { reviewedAt: 'desc' },
      select: {
        licenseNumber: true,
        licenseState: true,
        designation: true,
        theologyFramework: true,
        credentials: true,
      },
    })

    const verdict = classify(app)
    if (verdict.kind === 'unclear') {
      unclear.push(`  ${p.handle} (${p.displayName}) — ${verdict.why}`)
      continue
    }

    // Rates are stored as decimal currency on the listing and as integer cents
    // on the registry. Rounding, not truncating, so a $99.99 rate does not
    // silently become $99.98.
    const hourlyRateCents = p.startingRate ? Math.round(Number(p.startingRate) * 100) : 0

    if (dryRun) {
      console.log(`  would create ${verdict.providerType} for ${p.handle} — ${verdict.why}`)
      created++
      continue
    }

    await prisma.$transaction(async (tx) => {
      const counselor = await tx.counselor.create({
        data: {
          providerType: verdict.providerType,
          userId: p.user.id,
          firstName: (p.user.firstName || p.displayName).slice(0, 50),
          lastName: (p.user.lastName || '—').slice(0, 50),
          emailAddress: p.user.email.slice(0, 100),
          hourlyRateCents,
          // Never inherited from isPublished. Approval must be re-made against
          // the credential now recorded in the extension tables.
          isApproved: false,
        },
      })
      await tx.coachProfile.update({
        where: { id: p.id },
        data: { counselorId: counselor.id },
      })
    })
    console.log(`  created ${verdict.providerType} for ${p.handle} — ${verdict.why}`)
    created++
  }

  console.log(`\ncreated: ${created}`)
  if (unclear.length) {
    console.log(`\n${unclear.length} listing(s) NOT classified — classify these by hand`)
    console.log('rather than letting the script guess a credential:')
    unclear.forEach((u) => console.log(u))
  }
  console.log('\nEvery registry row is unapproved. Populate clinical_extensions or')
  console.log('pastoral_extensions, verify the credential, then set isApproved.')
}

// Guarded so the classifier above can be imported and tested without the
// script performing a backfill as a side effect of the import.
if (require.main === module) {
  main()
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => prisma.$disconnect())
}
