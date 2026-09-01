/**
 * Fails if `prisma/migrations` no longer rebuilds `prisma/schema.prisma`.
 *
 * This is the check that was missing. Thirty tables, three enum values and
 * eight columns reached the database through `prisma db push` and were never
 * captured in a migration, which broke `prisma migrate dev` for everyone and
 * left a third of the schema -- including safety_events and
 * covenant_case_profiles -- with no auditable change history.
 *
 * Nothing noticed, because nothing was looking. This looks.
 *
 *   npm run db:check
 *
 * Replays the whole migration history into a throwaway shadow database and
 * diffs the result against schema.prisma. Exits 0 only when the diff is empty.
 */
import './load-env'
import { execFileSync } from 'child_process'

const SHADOW_DB = 'myvow_drift_check'

function prisma(args: string[], opts: { quiet?: boolean } = {}): string {
  return execFileSync('npx', ['prisma', ...args], {
    encoding: 'utf8',
    stdio: opts.quiet ? ['ignore', 'pipe', 'ignore'] : ['ignore', 'pipe', 'inherit'],
    shell: process.platform === 'win32',
  })
}

/** Swaps the database name in a Postgres URL, preserving everything else. */
function withDatabase(url: string, database: string): string {
  const parsed = new URL(url)
  parsed.pathname = `/${database}`
  return parsed.toString()
}

function execSqlOnAdminDb(adminUrl: string, sql: string): void {
  execFileSync('npx', ['prisma', 'db', 'execute', '--url', adminUrl, '--stdin'], {
    input: sql,
    encoding: 'utf8',
    stdio: ['pipe', 'ignore', 'ignore'],
    shell: process.platform === 'win32',
  })
}

function main(): void {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    console.error('DATABASE_URL is not set; cannot check for drift.')
    process.exit(2)
  }

  const adminUrl = withDatabase(databaseUrl, 'postgres')
  const shadowUrl = withDatabase(databaseUrl, SHADOW_DB)

  console.log('Replaying migration history into a throwaway shadow database…')
  try {
    execSqlOnAdminDb(adminUrl, `DROP DATABASE IF EXISTS ${SHADOW_DB};`)
    execSqlOnAdminDb(adminUrl, `CREATE DATABASE ${SHADOW_DB};`)

    const diff = prisma(
      [
        'migrate',
        'diff',
        '--from-migrations',
        'prisma/migrations',
        '--to-schema-datamodel',
        'prisma/schema.prisma',
        '--shadow-database-url',
        shadowUrl,
        '--script',
      ],
      { quiet: true }
    )

    if (diff.includes('This is an empty migration')) {
      console.log('No drift: the migration history rebuilds schema.prisma exactly.')
      return
    }

    console.error('')
    console.error('SCHEMA DRIFT DETECTED')
    console.error('')
    console.error('prisma/migrations does not rebuild prisma/schema.prisma. The statements')
    console.error('below exist in the schema but in no migration -- almost always the result')
    console.error('of `prisma db push` against a live database.')
    console.error('')
    console.error(diff.trim())
    console.error('')
    console.error('To fix: capture the difference as a migration. See the recipe in')
    console.error('docs/schema-changes.md.')
    process.exit(1)
  } finally {
    try {
      execSqlOnAdminDb(adminUrl, `DROP DATABASE IF EXISTS ${SHADOW_DB};`)
    } catch {
      // A leftover scratch database is untidy, not a failure worth reporting
      // over the actual result.
    }
  }
}

main()
