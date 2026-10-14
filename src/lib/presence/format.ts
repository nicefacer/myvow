/**
 * Public wording for a coach's published reply time.
 *
 * Pure and database-free so every boundary is unit-testable. The input is the
 * whole-minute median from coachResponseMinutes; raw minutes are unreadable
 * once they pass an hour ("about 1440 minutes"), so this picks the unit.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

const MINUTES_PER_HOUR = 60
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

/**
 * "within a minute", "about 5 minutes", "about 2 hours", "about 3 days".
 * Rounds to the nearest whole unit and never reports a unit of zero.
 */
export function formatTypicalReply(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 1) return 'within a minute'
  if (minutes < MINUTES_PER_HOUR) return `about ${plural(Math.round(minutes), 'minute')}`
  if (minutes < MINUTES_PER_DAY) {
    const hours = Math.round(minutes / MINUTES_PER_HOUR)
    // 23.5h and above rounds to 24: that is a day, so say so.
    if (hours < 24) return `about ${plural(hours, 'hour')}`
  }
  return `about ${plural(Math.max(1, Math.round(minutes / MINUTES_PER_DAY)), 'day')}`
}

/** The storefront line: "Usually replies within a minute", "... in about 2 hours". */
export function usualReplyLine(minutes: number): string {
  const phrase = formatTypicalReply(minutes)
  return phrase.startsWith('within') ? `Usually replies ${phrase}` : `Usually replies in ${phrase}`
}
