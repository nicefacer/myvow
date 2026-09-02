/**
 * Small-cell suppression.
 *
 * An aggregate over a cohort of one is that person's record with a COUNT()
 * wrapped around it. Removing the eighteen Safe Harbor identifiers does not
 * help if the answer is "1 person in this church, this month, with this
 * outcome" -- the cohort itself identifies them.
 *
 * So buckets below a floor are withheld. Two details matter more than the
 * floor itself:
 *
 * Suppression is VISIBLE. A withheld bucket keeps its key and reports
 * suppressed, because a missing row reads as "none", which is a different and
 * wrong answer.
 *
 * Suppression is COMPLEMENTARY. Withholding one small cell while its siblings
 * and the total remain lets the withheld value be recovered by subtraction.
 * That step is the one naive implementations skip, and it is the reason they
 * leak.
 */

export interface Bucket {
  key: string
  count: number
}

export interface SuppressedBucket {
  key: string
  /** Null when withheld. */
  count: number | null
  suppressed: boolean
}

/**
 * The floor.
 *
 * Eleven, because it is the threshold HHS applies to its own public data
 * releases. Borrowing a number somebody else has already defended is better
 * than inventing one and having to defend it yourself.
 */
export const MIN_COHORT_SIZE = 11

export function suppressSmallCells(buckets: Bucket[]): SuppressedBucket[] {
  if (buckets.length === 0) return []

  const suppressed = new Set<string>()
  for (const b of buckets) {
    if (b.count < MIN_COHORT_SIZE) suppressed.add(b.key)
  }

  // Nothing withheld: nothing to protect, and no complementary pass needed.
  if (suppressed.size === 0) {
    return buckets.map((b) => ({ key: b.key, count: b.count, suppressed: false }))
  }

  // Complementary suppression. With exactly one bucket withheld, its value is
  // the total minus everything shown, so a second must go too -- the smallest
  // remaining, since that loses the least information.
  if (suppressed.size === 1) {
    const remaining = buckets
      .filter((b) => !suppressed.has(b.key))
      .sort((a, b) => a.count - b.count)

    if (remaining.length === 0) {
      // Only one bucket existed and it was too small.
    } else {
      suppressed.add(remaining[0].key)
    }
  }

  // If withholding leaves fewer than two buckets visible, the visible ones can
  // still be differenced against a total. Withhold everything: an empty answer
  // is the correct answer for a dataset this thin.
  const visibleCount = buckets.length - suppressed.size
  if (visibleCount > 0 && visibleCount < 2) {
    for (const b of buckets) suppressed.add(b.key)
  }

  return buckets.map((b) => ({
    key: b.key,
    count: suppressed.has(b.key) ? null : b.count,
    suppressed: suppressed.has(b.key),
  }))
}

/** Convenience for a reader: how much was withheld. */
export function suppressionSummary(buckets: SuppressedBucket[]): {
  total: number
  withheld: number
} {
  return {
    total: buckets.length,
    withheld: buckets.filter((b) => b.suppressed).length,
  }
}
