/**
 * Reports row-level-security coverage for whatever DATABASE_URL points at.
 *
 *   npm run db:rls
 *
 * Exits non-zero when a table the contract says is covered
 * (src/lib/security/rls-coverage.ts) is missing row security, is enabled
 * without FORCE, is missing a policy it is supposed to have, or when a table
 * exists that the contract says nothing about at all -- so this can run in a
 * deploy check as well as by hand.
 *
 * Read-only: it queries pg_class and pg_policy and writes nothing.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { PrismaClient } from '@prisma/client'
import {
  RLS_COVERED_TABLES,
  RLS_ELEVATED_ONLY,
  RLS_EXEMPT_TABLES,
  RLS_STATE_QUERY,
  RLS_TABLES_WITH_POLICY,
  rlsGaps,
  unaccountedTables,
  type RlsTableState,
} from '../src/lib/security/rls-coverage'

async function main(): Promise<void> {
  const prisma = new PrismaClient()
  try {
    const rows = await prisma.$queryRawUnsafe<RlsTableState[]>(RLS_STATE_QUERY)

    const app = rows.filter((r) => !(RLS_EXEMPT_TABLES as readonly string[]).includes(r.table))
    const enabled = app.filter((r) => r.enabled)
    const forced = app.filter((r) => r.enabled && r.forced)
    const policed = app.filter((r) => r.policies > 0)
    const gaps = rlsGaps(rows)
    const unaccounted = unaccountedTables(rows)

    console.log('Row-level security coverage')
    console.log('---------------------------')
    console.log(`application tables        : ${app.length}`)
    console.log(`row security ENABLED      : ${enabled.length}`)
    console.log(`also FORCEd               : ${forced.length}`)
    console.log(`carrying a policy         : ${policed.length}`)
    console.log(`declared covered          : ${RLS_COVERED_TABLES.length}`)
    console.log(`  of which policy-bearing : ${RLS_TABLES_WITH_POLICY.length}`)
    console.log(`  of which elevated-only  : ${RLS_ELEVATED_ONLY.length}`)
    console.log(`exempt by design          : ${RLS_EXEMPT_TABLES.length} (${RLS_EXEMPT_TABLES.join(', ')})`)
    console.log()

    if (gaps.length > 0) {
      console.error('GAPS against the contract:')
      for (const gap of gaps) console.error(`  - ${gap.table}: ${gap.problem}`)
      console.error()
    }

    if (unaccounted.length > 0) {
      console.error('UNACCOUNTED tables (the contract says nothing about these):')
      for (const table of unaccounted) console.error(`  - ${table}`)
      console.error()
      console.error('Add each to a list in src/lib/security/rls-coverage.ts --')
      console.error('a policy group if it has an owner, RLS_ELEVATED_ONLY if the')
      console.error('restricted role should be denied it outright.')
      console.error()
    }

    if (gaps.length === 0 && unaccounted.length === 0) {
      console.log('OK: every application table has ENABLE + FORCE, every')
      console.log('policy-bearing table has a policy, and no table is unaccounted for.')
      return
    }
    process.exitCode = 1
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
})
