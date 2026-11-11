/**
 * Can this machine actually reach the database?
 *
 *   npm run db:reach
 *
 * This exists for the same reason scripts/mail-check.ts does: a failed sign-in
 * cannot tell you whether the credentials were wrong, the schema drifted, or
 * the database was simply unreachable. All three look like "login is broken"
 * from the browser, and two of them look like an application bug when they are
 * not one.
 *
 * The specific failure this was written for: on Windows with Docker Desktop, a
 * stale `wslrelay.exe` can keep the loopback bind for a published port
 * (127.0.0.1 and ::1) after the forward behind it has died. It still ACCEPTS
 * TCP connections -- so every "is the port open?" check passes -- but it never
 * relays them, so no reply ever comes back. Because Windows prefers an
 * address-specific bind over a wildcard bind, that dead relay silently beats
 * Docker's working wildcard listener for anything connecting to `localhost`,
 * which is every query the app makes.
 *
 * Postgres is healthy throughout. The container answers on its own socket.
 * Only loopback is a black hole, and the app reports it as:
 *
 *   - registration -> HTTP 500 (the Prisma error is not caught)
 *   - sign-in      -> "That email and password combination was not recognised"
 *
 * Neither message mentions the database, which is what makes this expensive to
 * find by hand. So this script does not ask whether the port is open; it asks
 * whether a Postgres server actually answers on it, which is the only question
 * that distinguishes the two.
 *
 * Reports the host and port, never the password, so it is safe to run with
 * someone watching and safe to paste into a bug report.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import './load-env'
import net from 'net'
import { execFileSync } from 'child_process'

/** How long to wait for the server reply before calling it a black hole. */
const REPLY_TIMEOUT_MS = 8000

/**
 * The Postgres SSLRequest packet: int32 length (8) followed by the magic
 * int32 80877103.
 *
 * Every Postgres server answers this with exactly one byte -- 'S' (TLS
 * available) or 'N' (not) -- before any authentication happens. That makes it
 * the cheapest possible proof that something speaking the Postgres protocol is
 * on the other end, with no credentials, no database name, and no connection
 * left behind.
 */
function sslRequestPacket(): Buffer {
  const packet = Buffer.alloc(8)
  packet.writeInt32BE(8, 0)
  packet.writeInt32BE(80877103, 4)
  return packet
}

type ProbeResult =
  | { kind: 'answered'; reply: string }
  | { kind: 'black-hole' }
  | { kind: 'refused'; code: string }

/**
 * Opens a socket, sends the SSLRequest, and waits for the one-byte reply.
 *
 * The three outcomes are deliberately distinct, because they point at three
 * different problems:
 *   answered   -- a real Postgres is listening; look elsewhere.
 *   black-hole -- something accepted the connection and never spoke. This is
 *                 the stale-relay case above, and the reason for this file.
 *   refused    -- nothing is listening at all; the container is probably down.
 */
function probe(host: string, port: number): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    socket.setTimeout(REPLY_TIMEOUT_MS)

    const finish = (result: ProbeResult) => {
      socket.destroy()
      resolve(result)
    }

    socket.on('connect', () => socket.write(sslRequestPacket()))
    socket.on('data', (data) => finish({ kind: 'answered', reply: data.toString('latin1') }))
    socket.on('timeout', () => finish({ kind: 'black-hole' }))
    socket.on('error', (err: NodeJS.ErrnoException) =>
      finish({ kind: 'refused', code: err.code ?? 'UNKNOWN' })
    )
  })
}

/**
 * Who holds the bind for this port, on Windows.
 *
 * This is the evidence that names the culprit once a black hole is confirmed:
 * a `wslrelay` on 127.0.0.1 beside a `com.docker.backend` on the wildcard is
 * the exact signature. Returns null anywhere Get-NetTCPConnection does not
 * exist, which is every non-Windows host -- the probe above is the part that
 * matters, and it works everywhere.
 */
function listenersOnWindows(port: number): string[] | null {
  if (process.platform !== 'win32') return null

  // Get-Process is looked up per connection and may legitimately find nothing
  // (the owner can exit between the two calls), so the name is resolved
  // defensively rather than by dereferencing a possibly-null result.
  const script = [
    `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue |`,
    '  ForEach-Object {',
    '    $owner = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue',
    "    $name = if ($owner) { $owner.ProcessName } else { 'unknown' }",
    "    '{0}|{1}|{2}' -f $_.LocalAddress, $_.OwningProcess, $name",
    '  }',
  ].join('\n')

  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', timeout: 20_000 }
    )
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    // PowerShell missing or refused. Not fatal: the probe already told us
    // whether the database answers, which is the question that was asked.
    return null
  }
}

async function main(): Promise<void> {
  const raw = process.env.DATABASE_URL?.trim()
  if (!raw) {
    console.error('DATABASE_URL is not set, so there is nothing to reach.')
    console.error('Set it in .env and run this again.')
    process.exitCode = 1
    return
  }

  let host: string
  let port: number
  try {
    const url = new URL(raw)
    host = url.hostname || 'localhost'
    port = Number(url.port || 5432)
  } catch {
    console.error('DATABASE_URL is not a URL this script can parse.')
    process.exitCode = 1
    return
  }

  console.log(`Database target: ${host}:${port}`)
  console.log('')

  const result = await probe(host, port)

  if (result.kind === 'answered') {
    console.log(`PASS  A Postgres server answered on ${host}:${port} (replied ${result.reply}).`)
    console.log('')
    console.log('The database is reachable from this machine, so a sign-in or')
    console.log('registration failure is not a connectivity problem. Check schema')
    console.log('drift next:  npm run db:check')
    return
  }

  process.exitCode = 1

  if (result.kind === 'refused') {
    console.error(`FAIL  Nothing is listening on ${host}:${port} (${result.code}).`)
    console.error('')
    console.error('The database container is most likely not running. Start it, then')
    console.error('run this again.')
    return
  }

  // The black hole. This is the case the file was written for, so it gets the
  // full explanation and the remedy rather than a one-line error.
  console.error(`FAIL  ${host}:${port} accepted the connection but never answered.`)
  console.error('')
  console.error('Something is holding this port and relaying nowhere. Postgres itself')
  console.error('may well be fine: a port check or "docker ps" will look healthy, and')
  console.error('so will the socket inside the container. Every app query still fails.')
  console.error('')

  const listeners = listenersOnWindows(port)
  if (listeners && listeners.length > 0) {
    console.error(`Listeners on port ${port}:`)
    for (const line of listeners) {
      const [address, pid, name] = line.split('|')
      console.error(`  ${address.padEnd(16)} pid ${String(pid).padEnd(7)} ${name}`)
    }
    console.error('')
    console.error('If a wslrelay holds 127.0.0.1 (or ::1) while another process holds')
    console.error('the wildcard "::", the wslrelay is the stale one. Stop it by its pid')
    console.error('and loopback falls through to the listener that works:')
    console.error('')
    console.error('  Stop-Process -Id <pid> -Force')
    console.error('')
    console.error('Restarting the database container alone does NOT clear this, because')
    console.error('the stale bind lives on the host side, not in the container.')
    return
  }

  console.error('Restart the port forward (on Docker Desktop, restarting Docker Desktop')
  console.error('rebuilds every forward cleanly). Restarting the database container')
  console.error('alone does not clear it: the stale bind is on the host, not inside.')
}

main().catch((err) => {
  console.error('db:reach failed unexpectedly:', err)
  process.exitCode = 1
})
