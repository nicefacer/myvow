/**
 * Turning stored section rows into a render order.
 *
 * Pure, so the fallback and the always-visible rule are tested without a
 * database or a React render.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import {
  SECTION_KINDS,
  ALWAYS_VISIBLE,
  parseSettings,
  type CoachStorefrontSectionKind,
  type SectionSettings,
} from './sections'

export interface SectionRow {
  kind: CoachStorefrontSectionKind
  isVisible: boolean
  sortOrder: number
  settings: unknown
}

export interface ResolvedSection {
  kind: CoachStorefrontSectionKind
  settings: SectionSettings
}

const CANONICAL_INDEX = new Map(SECTION_KINDS.map((kind, i) => [kind, i]))

/**
 * The sections to render, in order.
 *
 * No rows at all means this profile has never been arranged -- every existing
 * published profile, and every freshly backfilled one. That falls back to the
 * canonical order, which reproduces the page as it rendered before sections
 * existed. A blank storefront would otherwise be the upgrade's visible
 * outcome. The same fallback applies when every stored kind is unrecognized.
 */
export function resolveLayout(rows: SectionRow[]): ResolvedSection[] {
  const known = rows.filter((row) => CANONICAL_INDEX.has(row.kind))

  if (known.length === 0) {
    return SECTION_KINDS.map((kind) => ({ kind, settings: parseSettings(kind, {}) }))
  }

  return known
    .filter((row) => row.isVisible || ALWAYS_VISIBLE.includes(row.kind))
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
      // A tie must not reorder between requests, so fall back to the
      // canonical order rather than leaving it to sort stability.
      return (CANONICAL_INDEX.get(a.kind) ?? 0) - (CANONICAL_INDEX.get(b.kind) ?? 0)
    })
    .map((row) => ({ kind: row.kind, settings: parseSettings(row.kind, row.settings) }))
}
