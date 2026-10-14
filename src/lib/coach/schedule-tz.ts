/**
 * Timezone helpers for the coach schedule UI (client-safe, no dependencies).
 * The calendar renders in the COACH's IANA timezone regardless of the browser's.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export type ZonedParts = { y: number; m: number; d: number; h: number; mi: number }

/** Wall-clock parts of an instant in a timezone. */
export function zonedParts(date: Date, tz: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  const out: Record<string, number> = {}
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value)
  }
  return { y: out.year, m: out.month, d: out.day, h: out.hour % 24, mi: out.minute }
}

/** 'yyyy-MM-dd' of an instant in a timezone. */
export function dayKey(date: Date, tz: string): string {
  const p = zonedParts(date, tz)
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
}

/** The instant at which the wall clock in `tz` reads the given date/time. */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  const wall = Date.UTC(y, m - 1, d, h, mi)
  let guess = wall
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(new Date(guess), tz)
    const seen = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi)
    guess -= seen - wall
  }
  return new Date(guess)
}

/** Parse 'yyyy-MM-dd' or 'yyyy-MM-ddTHH:mm' (wall clock in tz) into an instant; null if malformed. */
export function parseZoned(value: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value.trim())
  if (!m) return null
  const date = zonedToUtc(+m[1], +m[2], +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, tz)
  return Number.isNaN(date.getTime()) ? null : date
}

/** 'yyyy-MM-ddTHH:mm' wall clock of an instant in tz (for datetime-local inputs). */
export function toLocalInput(date: Date, tz: string): string {
  const p = zonedParts(date, tz)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${p.y}-${two(p.m)}-${two(p.d)}T${two(p.h)}:${two(p.mi)}`
}

export function formatTime(date: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(date)
}

export function formatDateTime(date: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

/** minutes-from-midnight -> 'HH:mm' (1440 -> '24:00'). */
export function minutesToHHmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

/** 'HH:mm' -> minutes from midnight; NaN if malformed. */
export function hhmmToMinutes(v: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim())
  if (!m) return NaN
  return Number(m[1]) * 60 + Number(m[2])
}
