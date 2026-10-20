/**
 * Generates a migration the way docs/schema-changes.md says to, without
 * anybody having to assemble three connection strings by hand.
 *
 *   npx ts-node --project scripts/tsconfig.json scripts/new-migration.ts <name>
 *   npm run db:new-migration -- <name>
 *
 * `prisma migrate dev` refuses to run non-interactively, which is most agent
 * and CI sessions, and `migrate diff --from-migrations` needs a shadow
 * database. This does both steps: it rebuilds a scratch `myvow_shadow` from
 * the migration history, diffs the schema against it, writes the SQL to a
 * timestamped directory, and strips the pgvector `DROP INDEX` that every diff
 * emits (Prisma cannot see an index it did not create, so it proposes dropping
 * it every time; dropping it would take the vector search down).
 *
 * It deliberately does NOT apply the migration. The recipe has a hand-editing
 * step between generating and applying -- triggers, CHECK constraints, and a
 * comment saying why the change exists -- and skipping it is how raw SQL gets
 * lost. Run `npx prisma migrate deploy` once the file reads the way it should.
 *
 * Connection strings are read from the environment and passed to Prisma as
 * arguments; none is printed, so a transcript of a run carries no credentials.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import './load-env'
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

const SHADOW_DB = 'myvow_shadow'

function urlFor(database: string): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${database}`
  return url.toString()
}

function prisma(args: string[], input?: string): string {
  return execFileSync('npx', ['prisma', ...args], {
    input,
    encoding: 'utf8',
    stdio: input === undefined ? ['ignore', 'pipe', 'inherit'] : ['pipe', 'pipe', 'inherit'],
    shell: process.platform === 'win32',
  })
}

/** A migration directory name: 14 digits of UTC, then the name given. */
function stamp(): string {
  const d = new Date()
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
}

function main() {
  const name = process.argv[2]
  if (!name || !/^[a-z0-9_]+$/.test(name)) {
    throw new Error('Pass a migration name in lower_snake_case, e.g. refund_requests.')
  }

  const admin = urlFor('postgres')
  // Rebuild the shadow database from scratch: a leftover one from a failed run
  // would diff against the wrong history and produce a migration that drops
  // real tables.
  prisma(['db', 'execute', '--url', admin, '--stdin'], `DROP DATABASE IF EXISTS ${SHADOW_DB};`)
  prisma(['db', 'execute', '--url', admin, '--stdin'], `CREATE DATABASE ${SHADOW_DB};`)

  const dir = join('prisma', 'migrations', `${stamp()}_${name}`)
  if (existsSync(dir)) throw new Error(`${dir} already exists.`)
  const sql = prisma([
    'migrate',
    'diff',
    '--from-migrations',
    'prisma/migrations',
    '--to-schema-datamodel',
    'prisma/schema.prisma',
    '--shadow-database-url',
    urlFor(SHADOW_DB),
    '--script',
  ])

  // The pgvector index lives in raw SQL, so every diff proposes dropping it.
  const stripped = sql
    .split('\n')
    .filter((line) => !/DROP INDEX .*(embedding|vector|_ivfflat|_hnsw)/i.test(line))
    .join('\n')
  const dropped = sql.split('\n').length - stripped.split('\n').length

  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'migration.sql'), stripped)
  prisma(['db', 'execute', '--url', admin, '--stdin'], `DROP DATABASE IF EXISTS ${SHADOW_DB};`)

  const lines = readFileSync(join(dir, 'migration.sql'), 'utf8').trim()
  console.log(`\nwrote ${join(dir, 'migration.sql')}`)
  if (dropped > 0) console.log(`stripped ${dropped} pgvector DROP INDEX line(s)`)
  if (!lines) {
    console.log('\nThe diff is EMPTY: the schema already matches the migration history.')
    return
  }
  console.log('\nNow read it, add any triggers or constraints and a comment saying why,')
  console.log('then apply it with:  npx prisma migrate deploy')
}

main()
