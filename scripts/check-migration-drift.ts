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

/**
 * Statements `migrate diff` always emits that are NOT drift.
 *
 * Every entry here is something Postgres supports and `schema.prisma` cannot
 * express, so the migration history legitimately contains a thing the schema
 * file does not. The diff therefore proposes removing it on every run.
 *
 * Keep this list tiny and exact. It is matched against whole statements, never
 * as a substring of the diff, so an unrelated change to the same table still
 * fails the check. Anything not listed here is drift.
 */
const EXPECTED_UNEXPRESSIBLE: { statement: string; reason: string }[] = [
  {
    statement: 'DROP INDEX "document_chunks_embedding_idx";',
    reason:
      "pgvector's ivfflat index type. Prisma's @@index(type:) accepts only " +
      'Gin, Gist, BTree, Hash, SpGist and Brin, so the index can live in the ' +
      'migration but not in schema.prisma.',
  },
  {
    statement: 'ALTER TABLE "document_chunks" ALTER COLUMN "contentSearch" DROP DEFAULT;',
    reason:
      'A GENERATED ALWAYS ... STORED column. Prisma has no syntax for a ' +
      'generated column, so it reads the generation expression as a plain ' +
      'DEFAULT and proposes dropping it. Dropping it would turn the keyword ' +
      'index into an ordinary column that every writer must remember to fill ' +
      '-- and the Azure Function, which inserts passages with its own role, ' +
      'would not fill it, leaving the rows a search is expected to find ' +
      'silently unsearchable.',
  },
  {
    statement: 'DROP INDEX "source_passages_embedding_idx";',
    reason:
      "pgvector's ivfflat index on the comparison corpus, for the same reason " +
      'as document_chunks_embedding_idx above. The two must stay the same ' +
      'method, opclass and list count: src/lib/theology/search.ts reads both ' +
      'tables in one UNION, and a difference between them would show up as ' +
      'one half of a comparison ranking worse than the other.',
  },
  {
    statement: 'DROP INDEX "resource_chunks_embedding_idx";',
    reason:
      "pgvector's ivfflat index type, on the knowledge corpus. Same reason as " +
      'document_chunks_embedding_idx: Prisma\'s @@index(type:) does not know ' +
      'ivfflat, so the index can live in the migration but not in ' +
      'schema.prisma.',
  },
  {
    statement: 'DROP INDEX "resource_permission_grants_one_live";',
    reason:
      'A partial unique index: at most one resource_permission_grants row per ' +
      'resource may have supersededAt IS NULL. Prisma has no syntax for a ' +
      'WHERE clause on an index, so it lives in the migration only. Removing ' +
      'it would let two live grants coexist for one resource, and "may we ' +
      'index this, quote it, train on it" would then depend on query order.',
  },
  {
    statement: 'DROP INDEX "finance_input_sets_one_live";',
    reason:
      'A partial unique index: at most one finance_input_sets row may have ' +
      'retiredAt IS NULL. Prisma has no syntax for a WHERE clause on an ' +
      'index, so it lives in the migration only. Removing it would let two ' +
      'live versions of the finance inputs coexist, and which one produced a ' +
      'given burn rate would depend on query order.',
  },
]

/**
 * Splits a diff script into statements and drops the expected ones.
 *
 * Returns whatever is left, which is real drift.
 */
function unexpectedStatements(diff: string): string[] {
  const expected = new Set(EXPECTED_UNEXPRESSIBLE.map((e) => e.statement))
  return diff
    .split(/\r?\n/)
    .map((line) => line.trim())
    // Comment lines like "-- DropIndex" carry no schema meaning on their own.
    .filter((line) => line.length > 0 && !line.startsWith('--'))
    .filter((line) => !expected.has(line))
}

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

    const unexpected = unexpectedStatements(diff)
    if (unexpected.length === 0) {
      console.log('No drift: the migration history rebuilds schema.prisma exactly.')
      for (const entry of EXPECTED_UNEXPRESSIBLE) {
        console.log(`  (ignored, not expressible in schema.prisma) ${entry.statement}`)
      }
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
