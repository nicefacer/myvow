/**
 * The withdrawal window (money-safety core, decision D3). The platform pays
 * sellers once a week: the control that lets a seller request a withdrawal is
 * open only from Thursday 16:00 up to, but not including, Friday 08:00 US
 * Eastern.
 *
 * The zone is the IANA name America/New_York and never a fixed UTC offset.
 * Literal EST is UTC-5 all year round, so an offset-based window would open an
 * hour late (and close an hour late) from March to November, while daylight
 * saving time is in force. The zone-local weekday, hour and minute are derived
 * with Intl.DateTimeFormat, which is built into Node and follows the tz
 * database, so no dependency is needed.
 *
 * The bounds are env-backed and validated the way clearing.ts is: an unset or
 * invalid value falls back to the documented default. Days are three-letter
 * names (SUN to SAT, any case); hours are 0 to 23 inclusive, in the zone.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const WITHDRAWAL_ZONE = 'America/New_York' as const

const DAY_MS = 86_400_000
const MINUTES_PER_DAY = 1440
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const

function parseDay(raw: string | undefined, fallback: number): number {
  const i = DAYS.indexOf((raw ?? '').trim().toUpperCase() as (typeof DAYS)[number])
  return i >= 0 ? i : fallback
}

function parseHour(raw: string | undefined, fallback: number): number {
  const v = Number.parseInt(raw ?? '', 10)
  return Number.isInteger(v) && v >= 0 && v <= 23 ? v : fallback
}

/** Weekday the window opens, 0 (Sunday) to 6 (Saturday). Default THU. */
export function windowOpenDay(env: NodeJS.ProcessEnv = process.env): number {
  return parseDay(env.MONEY_WINDOW_OPEN_DAY, 4)
}

/** Hour (0-23, Eastern) the window opens on its open day. Default 16. */
export function windowOpenHour(env: NodeJS.ProcessEnv = process.env): number {
  return parseHour(env.MONEY_WINDOW_OPEN_HOUR, 16)
}

/** Weekday the window closes, 0 (Sunday) to 6 (Saturday). Default FRI. */
export function windowCloseDay(env: NodeJS.ProcessEnv = process.env): number {
  return parseDay(env.MONEY_WINDOW_CLOSE_DAY, 5)
}

/** Hour (0-23, Eastern) the window closes on its close day; that hour is shut. Default 8. */
export function windowCloseHour(env: NodeJS.ProcessEnv = process.env): number {
  return parseHour(env.MONEY_WINDOW_CLOSE_HOUR, 8)
}

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: WITHDRAWAL_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
})

interface ZoneParts {
  year: number
  month: number
  day: number
  weekday: number
  hour: number
  minute: number
}

/** The wall-clock fields of an instant in WITHDRAWAL_ZONE. */
function zoneParts(at: Date): ZoneParts {
  const get: Record<string, string> = {}
  for (const p of formatter.formatToParts(at)) get[p.type] = p.value
  return {
    year: Number(get.year),
    month: Number(get.month),
    day: Number(get.day),
    weekday: DAYS.indexOf(get.weekday.toUpperCase().slice(0, 3) as (typeof DAYS)[number]),
    hour: Number(get.hour) % 24,
    minute: Number(get.minute),
  }
}

/** True while `now` falls inside the weekly window. Open bound inclusive, close bound exclusive. */
export function windowOpen(now: Date, env: NodeJS.ProcessEnv = process.env): boolean {
  const open = windowOpenDay(env) * MINUTES_PER_DAY + windowOpenHour(env) * 60
  const close = windowCloseDay(env) * MINUTES_PER_DAY + windowCloseHour(env) * 60
  if (open === close) return false
  const p = zoneParts(now)
  const t = p.weekday * MINUTES_PER_DAY + p.hour * 60 + p.minute
  // A window whose close is earlier in the week than its open wraps the week end.
  return open < close ? t >= open && t < close : t >= open || t < close
}

/**
 * The UTC instant at which the zone's wall clock reads y-m-d hour:00. The
 * offset is read from Intl at the candidate instant and re-read once, so the
 * answer is right on either side of a daylight-saving change.
 */
function zoneWallToInstant(y: number, m: number, d: number, hour: number): Date {
  const wall = Date.UTC(y, m - 1, d, hour, 0)
  const offsetAt = (ms: number): number => {
    const p = zoneParts(new Date(ms))
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60_000) * 60_000
  }
  const first = wall - offsetAt(wall)
  return new Date(wall - offsetAt(first))
}

/**
 * The next instant strictly after `now` at which the zone's wall clock reads
 * `weekday` at `hour`:00.
 *
 * The weekly money cycle has more than one such instant to find -- the window
 * opening, and the refund cutoff and Friday run that hang off it
 * (src/lib/money/refund-window.ts) -- and every one of them has to be derived
 * the same way, through Intl and the tz database, or two of them drift apart
 * across a daylight-saving change.
 */
export function nextZoneInstantAt(now: Date, weekday: number, hour: number): Date {
  const today = zoneParts(now)
  const base = Date.UTC(today.year, today.month - 1, today.day)
  // Eight local days always include the next occurrence of the weekday,
  // including the case where today is that weekday and its hour has passed.
  for (let k = 0; k <= 8; k++) {
    const day = new Date(base + k * DAY_MS)
    if (day.getUTCDay() !== weekday) continue
    const at = zoneWallToInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour)
    if (at.getTime() > now.getTime()) return at
  }
  // Unreachable: the loop spans more than a week.
  throw new Error('nextZoneInstantAt: no occurrence found within eight days')
}

/** The next instant strictly after `now` at which the window opens. */
export function nextWindowOpensAt(now: Date, env: NodeJS.ProcessEnv = process.env): Date {
  return nextZoneInstantAt(now, windowOpenDay(env), windowOpenHour(env))
}

