/**
 * @jest-environment node
 *
 * Every cron route must have a systemd service and timer.
 *
 * On Contabo nothing else schedules these routes. A route without a timer
 * never runs, and each one fails silently when it doesn't run (escrow stays
 * held, sermons stay queued, church metrics stop). This suite makes it
 * impossible to add a route under src/app/api/cron/ without also shipping its
 * schedule in deploy/systemd/.
 */
import fs from 'fs'
import path from 'path'

const ROOT = path.resolve(__dirname, '..')
const CRON_DIR = path.join(ROOT, 'src', 'app', 'api', 'cron')
const SYSTEMD_DIR = path.join(ROOT, 'deploy', 'systemd')

const routes = fs
  .readdirSync(CRON_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .filter((entry) => fs.existsSync(path.join(CRON_DIR, entry.name, 'route.ts')))
  .map((entry) => entry.name)
  .sort()

const unitFiles = fs.readdirSync(SYSTEMD_DIR)

function read(name: string): string {
  return fs.readFileSync(path.join(SYSTEMD_DIR, name), 'utf8')
}

/** Values of `key=` lines, ignoring comments. */
function directive(text: string, key: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => !line.startsWith('#') && line.startsWith(`${key}=`))
    .map((line) => line.slice(key.length + 1))
}

describe('cron schedules', () => {
  it('finds the known cron routes', () => {
    // Guards the discovery itself: an empty list would pass everything below.
    expect(routes).toEqual(expect.arrayContaining(['church-metrics', 'release-escrow', 'sermon-jobs']))
  })

  it('has no timer for a route that does not exist', () => {
    const scheduled = unitFiles
      .map((file) => /^myvow-cron-(.+)\.(service|timer)$/.exec(file)?.[1])
      .filter((name): name is string => Boolean(name))
    expect([...new Set(scheduled)].sort()).toEqual(routes)
  })

  describe.each(routes)('%s', (route) => {
    const serviceName = `myvow-cron-${route}.service`
    const timerName = `myvow-cron-${route}.timer`

    it('has a service and a timer', () => {
      expect(unitFiles).toContain(serviceName)
      expect(unitFiles).toContain(timerName)
    })

    it('calls exactly its own route', () => {
      const exec = directive(read(serviceName), 'ExecStart')
      expect(exec).toHaveLength(1)
      expect(exec[0]).toMatch(
        new RegExp(`^/usr/local/libexec/myvow/myvow-cron-call /api/cron/${route} \\d+$`)
      )
    })

    it('takes the secret from the environment file, never inline', () => {
      const service = read(serviceName)
      expect(directive(service, 'EnvironmentFile')).toEqual(['/etc/myvow/cron.env'])
      expect(service).not.toMatch(/Bearer/i)
      expect(directive(service, 'Environment')).toEqual([])
      expect(directive(service, 'Type')).toEqual(['oneshot'])
    })

    it('is sandboxed', () => {
      const service = read(serviceName)
      for (const [key, value] of [
        ['DynamicUser', 'yes'],
        ['NoNewPrivileges', 'yes'],
        ['ProtectSystem', 'strict'],
        ['ProtectHome', 'yes'],
        ['PrivateTmp', 'yes'],
        ['CapabilityBoundingSet', ''],
      ]) {
        expect(directive(service, key)).toEqual([value])
      }
    })

    it('lets curl time out before systemd kills it', () => {
      const service = read(serviceName)
      const maxTime = Number(/ (\d+)$/.exec(directive(service, 'ExecStart')[0])?.[1])
      const timeoutStart = Number(directive(service, 'TimeoutStartSec')[0])
      expect(maxTime).toBeGreaterThan(0)
      expect(timeoutStart).toBeGreaterThan(maxTime)
    })

    it('is scheduled persistently and starts its own service', () => {
      const timer = read(timerName)
      expect(directive(timer, 'OnCalendar')).toHaveLength(1)
      expect(directive(timer, 'Persistent')).toEqual(['true'])
      expect(directive(timer, 'Unit')).toEqual([serviceName])
      expect(directive(timer, 'WantedBy')).toEqual(['timers.target'])
    })

    it('is POST-only and checks CRON_SECRET, which is what the caller assumes', () => {
      const source = fs.readFileSync(path.join(CRON_DIR, route, 'route.ts'), 'utf8')
      expect(source).toMatch(/export async function POST\b/)
      expect(source).not.toMatch(/export async function GET\b/)

      // Either spelling counts: the literals inline, or isCronAuthorized from
      // lib/course-builder/http, which reads the same CRON_SECRET and compares
      // the Bearer header in constant time. coach-product-payouts uses the
      // helper, the other six are still inline; this used to demand the
      // literals, so moving a route onto the helper failed a test about
      // whether the route authorizes at all -- while making the comparison
      // timing-safe. What matters is that the route is guarded, not where the
      // comparison is written.
      const inline =
        source.includes('process.env.CRON_SECRET') && source.includes('`Bearer ${secret}`')
      const viaHelper = /\bisCronAuthorized\s*\(\s*req\b/.test(source)
      expect(inline || viaHelper).toBe(true)
    })

    it('is listed in the pre-launch checklist', () => {
      const checklist = fs.readFileSync(path.join(ROOT, 'docs', 'PRE-LAUNCH-CHECKLIST.md'), 'utf8')
      expect(checklist).toContain(`/api/cron/${route}`)
    })
  })

  it('pins the intended cadence of each known route', () => {
    // A change of schedule should be a deliberate edit here as well, not a
    // stray one in a unit file.
    expect(directive(read('myvow-cron-release-escrow.timer'), 'OnCalendar')).toEqual(['*-*-* *:00:00'])
    expect(directive(read('myvow-cron-sermon-jobs.timer'), 'OnCalendar')).toEqual(['*:0/2'])
    expect(directive(read('myvow-cron-church-metrics.timer'), 'OnCalendar')).toEqual([
      '*-*-* 00:30:00 UTC',
    ])
    // After the withdrawal window closes Friday 08:00 Eastern, in winter and summer.
    expect(directive(read('myvow-cron-friday-settlement.timer'), 'OnCalendar')).toEqual([
      'Fri *-*-* 13:30:00 UTC',
    ])
    // Daily and off-peak: dormancy is measured in days, and the run is idempotent.
    expect(directive(read('myvow-cron-dormant-balances.timer'), 'OnCalendar')).toEqual(['*-*-* 04:20:00 UTC'])
  })

  it('keeps the secret off the command line in the helper', () => {
    const helper = read('myvow-cron-call')
    expect(helper.startsWith('#!/bin/sh\n')).toBe(true)
    expect(helper).toContain('--header @-')
    // The only place the secret is expanded is the printf builtin's argument.
    const uses = helper.split('\n').filter((line) => line.includes('$CRON_SECRET'))
    expect(uses).toEqual([`printf 'Authorization: Bearer %s\\n' "$CRON_SECRET" |`])
  })
})
