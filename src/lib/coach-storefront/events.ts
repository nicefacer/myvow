/**
 * Storefront event capture (spec 6.1). Writes CoachStorefrontEvent rows.
 *
 * Every write is best-effort and never blocks a render or a checkout: a
 * failed insert is logged and swallowed, exactly as notify already does.
 *
 * No viewer identity is ever written -- not a user id, an IP, a session id or
 * a user agent. Callers pass only what the event is about (a profile, a kind,
 * an optional target and directory position). Keep it that way: the table's
 * whole privacy argument is that it cannot hold an audience list.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { CoachStorefrontEventKind } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export type StorefrontEvent = {
  profileId: string
  kind: CoachStorefrontEventKind
  targetKey?: string | null
  position?: number | null
}

/** targetKey is capped by the column; anything longer is cut, never rejected. */
const TARGET_MAX = 200

function clean(event: StorefrontEvent) {
  const position =
    typeof event.position === 'number' && Number.isInteger(event.position) && event.position > 0 && event.position < 100_000
      ? event.position
      : null
  return {
    profileId: event.profileId,
    kind: event.kind,
    targetKey: event.targetKey ? event.targetKey.slice(0, TARGET_MAX) : null,
    position,
  }
}

export async function recordEvents(events: StorefrontEvent[]): Promise<void> {
  if (events.length === 0) return
  try {
    await prisma.coachStorefrontEvent.createMany({ data: events.map(clean) })
  } catch (err) {
    console.warn('[storefront-events] write failed', err instanceof Error ? err.name : typeof err)
  }
}

export async function recordEvent(event: StorefrontEvent): Promise<void> {
  await recordEvents([event])
}

/**
 * Records against a storefront by handle. A handle that does not resolve to a
 * PUBLISHED profile belongs to no coach -- including the development-only
 * sample coaches -- and is recorded nowhere: there is no one to attribute it
 * to.
 */
export async function recordForHandle(handle: string, event: Omit<StorefrontEvent, 'profileId'>): Promise<void> {
  try {
    const profile = await prisma.coachProfile.findFirst({
      where: { handle, isPublished: true },
      select: { id: true },
    })
    if (profile) await recordEvent({ ...event, profileId: profile.id })
  } catch (err) {
    console.warn('[storefront-events] handle lookup failed', err instanceof Error ? err.name : typeof err)
  }
}

/** A directory position from a `?pos=` link, or null when absent or nonsense. */
export function parsePosition(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value || !/^\d{1,5}$/.test(value)) return null
  const n = Number.parseInt(value, 10)
  return n > 0 ? n : null
}

/**
 * The only shape a click beacon may carry: lowercase words, digits and
 * : _ - separators. A coach sees these keys in her own dashboard, so free text
 * from a browser must not reach the table.
 */
export const CLICK_TARGET = /^[a-z0-9][a-z0-9:_-]{0,99}$/
