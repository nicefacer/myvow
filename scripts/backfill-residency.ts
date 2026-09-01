/**
 * Backfill: give every existing user a declared country and a derived region.
 *
 *   npm run residency:backfill              # report only
 *   npm run residency:backfill -- --commit  # write
 *
 * Everyone in the database predates the field and the launch is US-first, so
 * US / US_EAST is a statement of fact rather than an assumption. Anyone whose
 * country differs can correct it from account settings, which recomputes the
 * region.
 *
 * Nothing moves. There is one deployment; the columns record where people are,
 * they do not put their data there.
 *
 * Idempotent: only rows with no country are touched, so a second run is a
 * no-op. Dry-run by default.
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { regionForCountry } from '../src/lib/residency/regions'

const prisma = new PrismaClient()
const COMMIT = process.argv.includes('--commit')
const DEFAULT_COUNTRY = 'US'

async function main() {
  console.log(COMMIT ? 'Backfilling residency (COMMIT)' : 'Dry run — no writes')

  const pending = await prisma.user.count({ where: { residencyCountry: null } })
  console.log(`users with no country: ${pending}`)

  if (!COMMIT) {
    console.log(
      `would set ${pending} to ${DEFAULT_COUNTRY} / ${regionForCountry(DEFAULT_COUNTRY)}`
    )
    console.log('Re-run with --commit to write.')
    return
  }

  const result = await prisma.user.updateMany({
    where: { residencyCountry: null },
    data: {
      residencyCountry: DEFAULT_COUNTRY,
      dataRegion: regionForCountry(DEFAULT_COUNTRY),
    },
  })
  console.log(`updated: ${result.count}`)

  const remaining = await prisma.user.count({ where: { residencyCountry: null } })
  console.log(`remaining without a country: ${remaining}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
