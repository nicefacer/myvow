/**
 * Recreates the disposable integration-test database from the migration
 * history.
 *
 *   npm run test:db:reset
 *
 * Integration tests do not clean up after themselves: escrow_audit_trail is
 * append-only by database trigger, so a teardown that deleted its rows would
 * either fail or -- worse -- mean the guarantee was not real. Resetting the
 * whole database is the honest alternative.
 *
 * Uses `prisma db execute` rather than a Postgres driver so this adds no
 * dependency the application does not already carry.
 */
import './load-env'
import { execSync } from 'child_process'

const TEST_DB = 'myvow_test'

function urlFor(database: string): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${database}`
  return url.toString()
}

function runSql(sql: string, url: string) {
  execSync(`npx prisma db execute --url "${url}" --stdin`, {
    input: sql,
    stdio: ['pipe', 'ignore', 'inherit'],
  })
}

function main() {
  const admin = urlFor('postgres')

  // Terminate stragglers first: DROP DATABASE fails while a connection is open.
  runSql(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
     WHERE datname = '${TEST_DB}' AND pid <> pg_backend_pid();`,
    admin
  )
  runSql(`DROP DATABASE IF EXISTS ${TEST_DB};`, admin)
  runSql(`CREATE DATABASE ${TEST_DB};`, admin)
  console.log(`recreated ${TEST_DB}`)

  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: urlFor(TEST_DB) },
  })
  console.log(`${TEST_DB} is ready.`)
}

main()
