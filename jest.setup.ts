import '@testing-library/jest-dom'

// jsdom (the default testEnvironment) does not implement the fetch API, but
// `next/server` reads `Request`/`Response`/`Headers` off the global object at
// module-load time -- so importing any route handler module under jsdom
// throws `ReferenceError: Request is not defined` before a single test runs.
// Polyfill from undici (already vendored as a Next.js dependency) rather than
// switching affected test files to the node environment.
if (typeof (globalThis as any).TextEncoder === 'undefined') {
  const { TextEncoder, TextDecoder } = require('util')
  Object.assign(globalThis, { TextEncoder, TextDecoder })
}
if (typeof (globalThis as any).ReadableStream === 'undefined') {
  const { ReadableStream, WritableStream, TransformStream } = require('stream/web')
  Object.assign(globalThis, { ReadableStream, WritableStream, TransformStream })
}
if (typeof (globalThis as any).MessagePort === 'undefined') {
  const { MessageChannel, MessagePort } = require('worker_threads')
  Object.assign(globalThis, { MessageChannel, MessagePort })
}
if (typeof (globalThis as any).Request === 'undefined') {
  const { Request, Response, Headers, fetch } = require('undici')
  Object.assign(globalThis, { Request, Response, Headers, fetch })
}

// Mail is blocked in tests by src/lib/email.ts, which checks JEST_WORKER_ID.
//
// It is NOT done here, and the reason is worth keeping: deleting SMTP_HOST in
// this file does not work. next/jest loads .env AFTER setupFilesAfterEnv, so
// the variable comes straight back and every notification a test produced went
// on opening a real SMTP connection to a real address. Jest's own worker
// variable is the one thing env loading cannot undo.

// Throwaway keys so the crypto helpers are exercisable in tests. `||=` so a
// real key in the environment is never overridden.
process.env.ENCRYPTION_KEY ||= '0'.repeat(64)
process.env.BLIND_INDEX_KEY ||= '1'.repeat(64)

// PHI envelope encryption: a fixed test KEK and a freshly wrapped test DEK, so
// every suite runs against a live cache exactly as production does after boot.
process.env.PHI_KEK ||= '4'.repeat(64)
process.env.PHI_KEK_PROVIDER ||= 'env'

// Cap each suite's Prisma connection pool.
//
// Prisma sizes a pool at num_cpus * 2 + 1 when nothing says otherwise, so the
// figure depends on the machine: 9 on a 4-core box, more on a bigger runner.
// Suites share one worker (maxWorkers: 1), and each test file builds its own
// client, so the pools of any files that do not disconnect are live at the
// same time. Measured peak before the disconnects were added: 108 connections
// against Postgres's default max_connections of 100 -- only just over, which
// is why suites failed intermittently with "too many clients already" and the
// failing set moved between runs rather than staying put.
//
// The suites now disconnect in afterAll, which is the actual fix. This is the
// floor under it: one forgotten disconnect should cost a few connections, not
// the whole run, and the budget should not depend on how many cores the
// machine has. Appended only when absent, so an explicit setting still wins.
//
// 2026-10-20: the suite passed 400 files and hit the ceiling again -- a whole
// run failed with "too many clients already" partway through, and the failing
// set looked like 49 broken suites rather than one exhausted database. The
// development container was raised to max_connections = 500 (and
// shared_buffers = 512MB, which Postgres wants alongside it):
//
//   docker exec myvow-pg psql -U postgres -c "ALTER SYSTEM SET max_connections = 500;"
//   docker exec myvow-pg psql -U postgres -c "ALTER SYSTEM SET shared_buffers = '512MB';"
//   docker restart myvow-pg
//
// ALTER SYSTEM writes postgresql.auto.conf inside the data volume, so it
// survives a restart but NOT a recreated volume. A fresh machine starts at 100
// again, and the symptom there is a full run whose failures wander between
// runs -- so check this before chasing a test.
//
// The integration suites repoint DATABASE_URL at myvow_test by replacing the
// pathname of this URL, which keeps the query string -- so setting it here
// reaches all of them without touching a single test file.
if (process.env.DATABASE_URL) {
  try {
    const url = new URL(process.env.DATABASE_URL)
    if (!url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', '5')
    }
    // Five seconds is Prisma's default patience for opening a connection, and
    // it is too little HERE specifically: see waitForDatabasePort below for
    // what stalls on this machine and for how long.
    if (!url.searchParams.has('connect_timeout')) {
      url.searchParams.set('connect_timeout', '30')
    }
    process.env.DATABASE_URL = url.toString()
  } catch {
    // Not a parseable URL. Leave it exactly as given: whatever reads it next
    // will report the problem better than a setup file can.
  }
}

/**
 * Wait for the database's published port to answer, before an integration
 * suite starts.
 *
 * Docker Desktop on Windows publishes 5433 through a user-space proxy, and the
 * proxy intermittently stops answering for the better part of a minute while
 * the container, Postgres and its connection count are all perfectly healthy.
 * Any suite unlucky enough to open its first connection during a stall dies
 * with "Can't reach database server at localhost:5433" in beforeAll, and every
 * test in it is reported failed.
 *
 * The damage is in how convincing that looks. Two consecutive full runs failed
 * 4 and then 11 suites, with no overlap between the sets and nothing in common
 * but the message -- which reads as real, moving breakage and costs an hour of
 * reading innocent code. So the harness waits the stall out instead of failing
 * into it.
 *
 * It is a bare TCP connect, not a query: it tests the one thing that breaks,
 * costs about a millisecond when all is well, and needs no client. On a
 * machine where the port is genuinely absent, suites now say so once, plainly,
 * after 90 seconds, rather than each inventing its own diagnosis.
 */
async function waitForDatabasePort(): Promise<void> {
  let host: string
  let port: number
  try {
    const url = new URL(process.env.DATABASE_URL as string)
    host = url.hostname
    port = Number(url.port || 5432)
  } catch {
    return
  }

  const net = require('net') as typeof import('net')
  const answers = () =>
    new Promise<boolean>((resolve) => {
      const socket = net.createConnection({ host, port })
      const settle = (answered: boolean) => {
        socket.destroy()
        resolve(answered)
      }
      socket.setTimeout(5_000)
      socket.once('connect', () => settle(true))
      socket.once('timeout', () => settle(false))
      socket.once('error', () => settle(false))
    })

  const deadline = Date.now() + 90_000
  for (let attempt = 1; ; attempt += 1) {
    if (await answers()) {
      // Worth saying out loud: it means a stall happened and was ridden out,
      // so a slow run has an explanation that is not the tests.
      if (attempt > 1) console.warn(`[test-db] port ${port} answered on attempt ${attempt}`)
      return
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `The test database did not answer on port ${port} within 90 seconds. ` +
          'Start it (docker start myvow-pg) or, if it is already up, restart Docker Desktop -- ' +
          'its port proxy wedges and a container restart does not clear it.'
      )
    }
    // A refused connection comes back at once, so without this the wait would
    // spin and hammer the thing it is waiting for. No integration suite uses
    // fake timers, so this is a real two seconds.
    await new Promise((resume) => setTimeout(resume, 2_000))
  }
}

beforeAll(async () => {
  // Only the suites that talk to Postgres, named by convention, so the other
  // 267 files do not each open a socket to prove a point.
  if (process.env.DATABASE_URL && /\.integration\.test\./.test(expect.getState().testPath ?? '')) {
    await waitForDatabasePort()
  }

  const crypto = require('crypto')
  const { EnvKekProvider } = require('@/lib/crypto/env-kek')
  const { initEncryption, isInitialized } = require('@/lib/crypto/data-key')
  if (!process.env.WRAPPED_DEK) {
    const wrapped = await new EnvKekProvider(process.env.PHI_KEK).wrapDek(crypto.randomBytes(32))
    process.env.WRAPPED_DEK = Buffer.from(
      JSON.stringify({ activeVersion: 2, keys: { '2': wrapped.toString('base64') } })
    ).toString('base64')
  }
  if (!isInitialized()) await initEncryption()
  // Longer than the 30s testTimeout, because waiting out a port stall is the
  // whole point and a hook that times out at 30s would report it as a failure
  // of this file instead.
}, 120_000)
