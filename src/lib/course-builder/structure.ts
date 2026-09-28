/**
 * Pure helpers for the course tree: ordering, moving, slugs and durations.
 *
 * Kept free of Prisma so the rules that decide the shape of a course are unit
 * tested directly; src/lib/course-builder/repository.ts applies their results.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { hexSuffix } from './ids'

export class CourseStructureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CourseStructureError'
  }
}

/**
 * Validate a requested order against the ids that actually exist under one
 * parent. The request must be a permutation: every existing id exactly once,
 * nothing extra. Anything else means the client's view is stale or forged,
 * and applying a partial order would silently drop or duplicate items.
 */
export function assertPermutation(existingIds: readonly string[], orderedIds: readonly string[]): void {
  if (orderedIds.length !== existingIds.length) {
    throw new CourseStructureError('The new order does not list every item exactly once.')
  }
  const existing = new Set(existingIds)
  const seen = new Set<string>()
  for (const id of orderedIds) {
    if (!existing.has(id) || seen.has(id)) {
      throw new CourseStructureError('The new order does not list every item exactly once.')
    }
    seen.add(id)
  }
}

/** Positions to write after a reorder: dense 0..n-1 in the requested order. */
export function positionsFor(orderedIds: readonly string[]): { id: string; position: number }[] {
  return orderedIds.map((id, position) => ({ id, position }))
}

/**
 * Plan a move of one item into a (possibly different) parent at an index.
 *
 * Returns the full new order of the source parent (with the item removed) and
 * of the target parent (with it inserted), both dense. When source and target
 * are the same parent this is a single reorder.
 */
export function planMove(input: {
  itemId: string
  sourceIds: readonly string[]
  targetIds: readonly string[]
  sameParent: boolean
  toIndex: number
}): { source: string[]; target: string[] } {
  const { itemId, sourceIds, targetIds, sameParent } = input
  if (!sourceIds.includes(itemId)) throw new CourseStructureError('Item is not where the move says it is.')
  const source = sourceIds.filter((id) => id !== itemId)
  const base = sameParent ? source : targetIds.filter((id) => id !== itemId)
  const index = Math.max(0, Math.min(input.toIndex, base.length))
  const target = [...base.slice(0, index), itemId, ...base.slice(index)]
  return sameParent ? { source: target, target } : { source, target }
}

/** Where a newly appended child goes. */
export function nextPosition(existingPositions: readonly number[]): number {
  return existingPositions.length === 0 ? 0 : Math.max(...existingPositions) + 1
}

/**
 * A URL slug for a course title, with a random suffix so two coaches can both
 * publish "Healing After Betrayal" without colliding and without an
 * existence check racing another request. The suffix is not a secret; it only
 * has to be unlikely to repeat.
 */
export function courseSlug(title: string, suffix: string = hexSuffix()): string {
  const base = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')
  return `${base || 'course'}-${suffix}`
}

/** Total minutes for a course from its lessons' estimates. */
export function totalMinutes(sections: { lessons: { estimatedMinutes: number }[] }[]): number {
  return sections.reduce(
    (sum, s) => sum + s.lessons.reduce((acc, l) => acc + Math.max(0, l.estimatedMinutes), 0),
    0
  )
}

export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return 'Not estimated'
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`
}
