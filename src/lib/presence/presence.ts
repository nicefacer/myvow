/**
 * Who is online right now.
 *
 * Online is DERIVED from a heartbeat timestamp, never stored as a boolean. A
 * browser that closes without saying goodbye simply stops heartbeating and
 * lapses on its own, so nothing has to sweep stale rows and no user is left
 * showing as available when they are not.
 *
 * `isOnlineAt` is pure so the window rule is testable without a database.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

/**
 * How long a heartbeat counts for. Longer than the client's heartbeat interval
 * by enough that one dropped request does not flicker a coach offline.
 */
export const PRESENCE_WINDOW_SECONDS = 90

/** Whether a last-seen timestamp still counts as online. Pure. */
export function isOnlineAt(
  lastSeenAt: Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!lastSeenAt) return false
  return now.getTime() - lastSeenAt.getTime() <= PRESENCE_WINDOW_SECONDS * 1000
}

/** Records that this user is active now. Idempotent per user. */
export async function touchPresence(userId: string): Promise<void> {
  const lastSeenAt = new Date()
  await prisma.userPresence.upsert({
    where: { userId },
    update: { lastSeenAt },
    create: { userId, lastSeenAt },
  })
}

export async function isUserOnline(userId: string): Promise<boolean> {
  const row = await prisma.userPresence.findUnique({
    where: { userId },
    select: { lastSeenAt: true },
  })
  return isOnlineAt(row?.lastSeenAt)
}

/**
 * Online state for several users in one query, for a list view. Every id asked
 * about appears in the map, including ids with no row at all.
 */
export async function onlineSince(userIds: string[]): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>()
  if (userIds.length === 0) return map

  const rows = await prisma.userPresence.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true, lastSeenAt: true },
  })
  const seen = new Map(rows.map((r) => [r.userId, r.lastSeenAt]))
  const now = new Date()
  for (const id of userIds) map.set(id, isOnlineAt(seen.get(id), now))
  return map
}
