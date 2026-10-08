/**
 * Slice 20b: open-slot generation for client self-booking.
 *
 * A coach's bookable slots are their weekly availability windows (interpreted
 * in each window's own IANA timezone, DST-correct) expanded into back-to-back
 * service-duration slots, minus time off, minus SCHEDULED appointments, minus
 * PENDING booking requests, future-only.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { zonedParts, zonedToUtc } from '@/lib/coach/schedule-tz'

export type Slot = { startAt: Date; endAt: Date }

export class SlotError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'SlotError'
  }
}

const DEFAULT_DURATION_MINUTES = 60
/** Upper bound on the generated range so a hostile range cannot fan out unbounded. */
const MAX_RANGE_DAYS = 92
const DAY_MS = 86_400_000
const MIN_MS = 60_000

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && aEnd > bStart

/**
 * Open slots for `serviceId` within `[from, to)`. Returns [] (never throws) when
 * the service does not belong to the coach's published profile. `now` is
 * injectable for tests; slots must start strictly after it.
 */
export async function openSlots(
  coachUserId: string,
  serviceId: string,
  from: Date,
  to: Date,
  now: Date = new Date(),
): Promise<Slot[]> {
  const fromMs = from.getTime()
  const toMs = Math.min(to.getTime(), fromMs + MAX_RANGE_DAYS * DAY_MS)
  if (Number.isNaN(fromMs) || Number.isNaN(toMs) || toMs <= fromMs) return []

  const service = await prisma.coachService.findFirst({
    where: { id: serviceId, profile: { userId: coachUserId, isPublished: true } },
    select: { durationMinutes: true },
  })
  if (!service) return []
  const durationMin = service.durationMinutes && service.durationMinutes > 0 ? service.durationMinutes : DEFAULT_DURATION_MINUTES
  const durationMs = durationMin * MIN_MS

  const windows = await prisma.coachAvailability.findMany({
    where: { coachUserId },
    select: { dayOfWeek: true, startMinutes: true, endMinutes: true, timezone: true },
  })
  if (windows.length === 0) return []

  const nowMs = now.getTime()
  const candidates: Slot[] = []
  const seen = new Set<number>()
  // One extra day each side covers timezones whose local date differs from UTC's.
  const days = Math.ceil((toMs - fromMs) / DAY_MS) + 2

  for (const w of windows) {
    const start = zonedParts(new Date(fromMs), w.timezone)
    for (let i = -1; i < days; i++) {
      // Calendar arithmetic on the local date; UTC is only a neutral carrier here.
      const local = new Date(Date.UTC(start.y, start.m - 1, start.d + i))
      if (local.getUTCDay() !== w.dayOfWeek) continue
      const y = local.getUTCFullYear()
      const m = local.getUTCMonth() + 1
      const d = local.getUTCDate()
      const winStart = zonedToUtc(y, m, d, Math.floor(w.startMinutes / 60), w.startMinutes % 60, w.timezone).getTime()
      const winEnd = zonedToUtc(y, m, d, Math.floor(w.endMinutes / 60), w.endMinutes % 60, w.timezone).getTime()
      for (let s = winStart; s + durationMs <= winEnd; s += durationMs) {
        if (s < fromMs || s >= toMs || s <= nowMs || seen.has(s)) continue
        seen.add(s)
        candidates.push({ startAt: new Date(s), endAt: new Date(s + durationMs) })
      }
    }
  }
  if (candidates.length === 0) return []

  candidates.sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
  const first = candidates[0].startAt
  const last = candidates[candidates.length - 1].endAt

  const rangeWhere = { coachUserId, startAt: { lt: last }, endAt: { gt: first } }
  const [timeOff, appointments, pending] = await Promise.all([
    prisma.coachTimeOff.findMany({ where: rangeWhere, select: { startAt: true, endAt: true } }),
    prisma.coachAppointment.findMany({ where: { ...rangeWhere, status: 'SCHEDULED' }, select: { startAt: true, endAt: true } }),
    prisma.bookingRequest.findMany({ where: { ...rangeWhere, status: 'PENDING' }, select: { startAt: true, endAt: true } }),
  ])
  const blocks = [...timeOff, ...appointments, ...pending].map((b) => [b.startAt.getTime(), b.endAt.getTime()] as const)

  return candidates.filter((slot) => {
    const s = slot.startAt.getTime()
    const e = slot.endAt.getTime()
    return !blocks.some(([bs, be]) => overlaps(s, e, bs, be))
  })
}
