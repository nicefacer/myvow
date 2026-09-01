/**
 * Converts coach_services.price (Decimal) into priceCents (Int).
 *
 * C1's booking route was doing Number(price) * 100 on every booking, a
 * decimal-to-float-to-cents round trip. This moves the conversion to one
 * place, once, using the Decimal's own string form rather than a float.
 *
 * Idempotent: rows already carrying a non-zero priceCents are skipped, so
 * re-running after an interruption costs nothing. Dry-run by default.
 *
 *   npm run prices:backfill              # report only
 *   npm run prices:backfill -- --commit  # write
 */
import './load-env'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const COMMIT = process.argv.includes('--commit')

async function main() {
  console.log(COMMIT ? 'Backfilling service prices (COMMIT)' : 'Dry run — no writes')

  const rows = await prisma.coachService.findMany({
    where: { priceCents: 0, price: { not: null } },
    select: { id: true, title: true, price: true },
  })

  let converted = 0
  for (const row of rows) {
    if (row.price === null) continue
    // Via the Decimal's own two-place string form, not a float: avoiding that
    // round trip is the entire point of this migration.
    const cents = Number(row.price.toFixed(2).replace('.', ''))
    if (!Number.isInteger(cents) || cents < 0) {
      console.error(`  skipping ${row.id} (${row.title}): cannot convert ${row.price}`)
      continue
    }
    console.log(`  ${row.title}: ${row.price} -> ${cents}c`)
    if (COMMIT) {
      await prisma.coachService.update({ where: { id: row.id }, data: { priceCents: cents } })
    }
    converted++
  }

  console.log(`converted: ${converted} of ${rows.length}`)
  if (!COMMIT) console.log('Re-run with --commit to write.')
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
