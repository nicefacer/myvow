/**
 * When a refund is worked and when it is sent (decision D5, confirmed as
 * amendment M5).
 *
 * The owner's cycle, in their words: "Since we payout on Friday, refunds will
 * be attended to from Monday to Thursday... Any refund that didn't come before
 * Thursday 4pm will be honoured from Monday. So refunds are sent on Fridays
 * only."
 *
 *   WORKED      Monday through Thursday.
 *   CUTOFF      Thursday 16:00 America/New_York, which is the same instant the
 *               withdrawal window opens.
 *   SENT        on Friday, in the Friday run, before any seller is paid.
 *
 * Every figure here is derived from the withdrawal window's own accessors
 * (window.ts) rather than restated. That is deliberate: the cutoff IS the
 * window opening, and the send day IS the window's close day, so a change to
 * one can never leave a refund queued for a Friday the payouts no longer run
 * on. The zone is the IANA name, so a daylight-saving change moves the UTC
 * instant and not the wall clock.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

import {
  WITHDRAWAL_ZONE,
  nextZoneInstantAt,
  windowCloseDay,
  windowOpenDay,
  windowOpenHour,
} from '@/lib/money/window'

export const REFUND_ZONE = WITHDRAWAL_ZONE

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/**
 * The hour the Friday run is scheduled for, in the zone. Default 9, which is
 * after the 08:00 close of the withdrawal window in both halves of the year;
 * the timer itself fires at 13:30 UTC (deploy/systemd/README.md), so this is
 * the hour a queued refund is PROMISED for and not the cron's own clock.
 */
export function refundRunHour(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.MONEY_REFUND_RUN_HOUR ?? '', 10)
  if (!Number.isInteger(v) || v < 0 || v > 23) return 9
  if ((env.MONEY_REFUND_RUN_HOUR ?? '').trim() !== String(v)) return 9
  return v
}

/** The weekday refunds are sent on: the day the withdrawal window closes. */
export function refundSendDay(env: NodeJS.ProcessEnv = process.env): number {
  return windowCloseDay(env)
}

/**
 * Whether refunds are being worked at `now`: Monday through the cutoff day.
 *
 * Monday is the start because the owner's cycle starts there, and the cutoff
 * day is the end because nothing agreed after it can reach that week's run.
 * Friday, Saturday and Sunday are not working days: Friday is the run itself.
 */
export function worksRefundsAt(now: Date, env: NodeJS.ProcessEnv = process.env): boolean {
  const weekday = zoneWeekday(now)
  return weekday >= 1 && weekday <= windowOpenDay(env)
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekdayFormat = new Intl.DateTimeFormat('en-US', { timeZone: REFUND_ZONE, weekday: 'short' })

/** The zone-local weekday of an instant, 0 (Sunday) to 6 (Saturday). */
function zoneWeekday(at: Date): number {
  return SHORT_DAYS.indexOf(weekdayFormat.format(at))
}

/** The next cutoff strictly after `now`: Thursday 16:00 in the zone. */
export function refundCutoffAt(now: Date, env: NodeJS.ProcessEnv = process.env): Date {
  return nextZoneInstantAt(now, windowOpenDay(env), windowOpenHour(env))
}

/**
 * The Friday run that will send a refund agreed at `agreedAt`.
 *
 * One rule, and the whole of M5: a refund is sent by the first run after the
 * cutoff it beat. Agreed on Tuesday, or on Thursday at 15:00, and it goes out
 * that same week. Agreed on Thursday at 16:01, and the next cutoff is a week
 * away, so it goes out the Friday after -- which is exactly what "honoured
 * from Monday" means in a cycle that only sends on Fridays.
 */
export function refundRunFor(agreedAt: Date, env: NodeJS.ProcessEnv = process.env): Date {
  const cutoff = refundCutoffAt(agreedAt, env)
  return nextZoneInstantAt(cutoff, refundSendDay(env), refundRunHour(env))
}

/** Whether a refund agreed at `agreedAt` has missed the run it was queued for. */
export function missedItsRun(agreedAt: Date, now: Date, env: NodeJS.ProcessEnv = process.env): boolean {
  return now.getTime() >= refundRunFor(agreedAt, env).getTime()
}

/**
 * The cycle in words, for the refund policy page, a claim screen and the
 * emails. Derived, so the page cannot promise a day the code does not keep.
 */
export function describeRefundTiming(env: NodeJS.ProcessEnv = process.env): {
  worked: string
  cutoff: string
  sent: string
} {
  const cutoffDay = DAY_NAMES[windowOpenDay(env)]
  const hour = windowOpenHour(env)
  const clock = hour === 0 ? '12:00 midnight' : hour < 12 ? `${hour}:00 am` : hour === 12 ? '12:00 noon' : `${hour - 12}:00 pm`
  return {
    worked: `Monday to ${cutoffDay}`,
    cutoff: `${cutoffDay} at ${clock} US Eastern time`,
    sent: DAY_NAMES[refundSendDay(env)],
  }
}
