/**
 * Where boosted coaches sit in the directory (spec 6.4). Pure, so the server
 * (default listing) and the client (filtered views) order the same way.
 *
 * - A boost is live while `until` is in the future. Nothing clears it: an
 *   expired boost simply stops counting, with no job.
 * - Each placement leads only its own view: DIRECTORY_TOP the default listing,
 *   CATEGORY_TOP a specialty filter, SEARCH_RESULTS_TOP a keyword search.
 *   HOMEPAGE_FEATURED is a homepage slot and does not reorder the directory.
 * - Within a placement, most recently bought first (latest `until`), NEVER by
 *   amount paid: pricing position by bid would make the admin-set fee
 *   meaningless.
 * - Everyone else keeps the order they arrived in (a stable sort).
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type DirectoryBoost = { placement: string; until: string } | null

export type DirectoryContext = 'directory' | 'category' | 'search'

const PLACEMENT_FOR: Record<DirectoryContext, string> = {
  directory: 'DIRECTORY_TOP',
  category: 'CATEGORY_TOP',
  search: 'SEARCH_RESULTS_TOP',
}

/** The placement a boost holds right now, or null when there is none or it has lapsed. */
export function livePlacement(boost: DirectoryBoost, now: Date = new Date()): string | null {
  if (!boost) return null
  const until = new Date(boost.until)
  return Number.isFinite(until.getTime()) && until > now ? boost.placement : null
}

export function sortForContext<T extends { boost: DirectoryBoost }>(coaches: T[], context: DirectoryContext, now: Date = new Date()): T[] {
  const wanted = PLACEMENT_FOR[context]
  const leading = (c: T) => livePlacement(c.boost, now) === wanted
  return coaches
    .map((coach, index) => ({ coach, index }))
    .sort((a, b) => {
      const la = leading(a.coach)
      const lb = leading(b.coach)
      if (la !== lb) return la ? -1 : 1
      if (la && lb) {
        const diff = new Date(b.coach.boost!.until).getTime() - new Date(a.coach.boost!.until).getTime()
        if (diff !== 0) return diff
      }
      return a.index - b.index
    })
    .map((x) => x.coach)
}
