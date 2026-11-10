import type { MilestoneStatus } from '@prisma/client'
import { DIVISIONS, type Division } from '@/lib/divisions/registry'
import { MILESTONES } from '@/lib/roadmap-content'
import { CONTENT_PILLARS, type ContentPillar } from '@/lib/content-pillars'

/**
 * Derives the ChatRestore milestones page from the roadmap already in code.
 *
 * The page at chatrestore.<host>/milestones reads the AiMilestone table and
 * nothing else, and that table is only ever filled by hand in the back office
 * -- so the roadmap this repository actually declares (MILESTONES in
 * src/lib/roadmap-content.ts, resolved against the division registry) never
 * reached it, and the page sat empty behind its password. This is the bridge:
 * one row per division, grouped under the release that ships it.
 *
 * Derived rather than transcribed, for the reason the registry itself gives:
 * renaming or re-sequencing a division must not leave the investor-facing page
 * disagreeing with the code.
 *
 * What it deliberately does not do is claim anything the registry does not.
 * A division is LIVE or PLANNED there and nothing else, so no row is marked
 * in-progress, no percentage is made up, and no ship date is invented -- the
 * registry records none, and this page is read by investors.
 */

/** One release from the roadmap, as `MILESTONES` declares it. */
export interface RoadmapRelease {
  version: string
  name: string
  divisionIds: readonly string[]
}

/**
 * An AiMilestone ready to write. Mirrors the fields the back-office API
 * accepts (src/app/api/admin/ai-milestones/route.ts) and omits the three the
 * registry carries no answer for: targetDate, completedAt and any progress
 * beyond zero.
 */
export interface MilestoneSeedRow {
  title: string
  summary: string
  detail: string
  status: MilestoneStatus
  period: string
  progress: number
  sortOrder: number
  isPublished: boolean
}

/** The column heading on the page, worded as the roadmap page words it. */
function periodFor(release: RoadmapRelease): string {
  return `Version ${release.version} — ${release.name}`
}

/**
 * `schemaExtensions` is a blueprint field: the registry describes it as tables
 * the division needs *that do not exist yet*, which is true of the eleven
 * divisions still planned and false of the one that shipped --
 * marriage_milestone_ledger has been a migration since 20260914000000. Reading
 * "still needs" against a delivered division on an investor page would be a
 * claim against our own migration history, so the label follows the status.
 */
function schemaLabel(division: Division): string {
  return division.status === 'LIVE' ? 'Schema:' : 'Schema it still needs:'
}

export function roadmapMilestoneRows(
  releases: readonly RoadmapRelease[] = MILESTONES
): MilestoneSeedRow[] {
  const rows: MilestoneSeedRow[] = []

  for (const release of releases) {
    for (const id of release.divisionIds) {
      const division = DIVISIONS.find((d) => d.id === id)
      // The roadmap page falls back to printing the raw id here. A seed must
      // not: `youth_mental_health` as a milestone title on an investor page is
      // worse than a failed command.
      if (!division) {
        throw new Error(`Release ${release.version} names an unknown division: ${id}`)
      }

      rows.push({
        title: division.title,
        // The guardrail is the concrete thing each division turns on, which is
        // what a delivery record is for.
        summary: division.guardrail,
        detail: [
          `Compliance: ${division.compliance.join(', ')}.`,
          `Corpus: ${division.dataSources.join('; ')}.`,
          `${schemaLabel(division)} ${division.schemaExtensions.join('; ')}.`,
        ].join(' '),
        status: division.status === 'LIVE' ? 'COMPLETED' : 'PLANNED',
        period: periodFor(release),
        progress: 0,
        // Global, not per-period. The page orders by targetDate then
        // sortOrder, and none of these rows has a date, so a counter that
        // restarted inside each release would interleave 5.0 with 1.0.
        sortOrder: rows.length,
        isPublished: true,
      })
    }
  }

  return rows
}

/** The heading the content pillars group under on the page. */
export const PILLAR_PERIOD = 'Content — pillar pages'

/**
 * The content pillars as milestone rows, from src/lib/content-pillars.ts.
 *
 * Kept separate from roadmapMilestoneRows rather than appended to it: that
 * function is the division delivery record and its contract is one row per
 * division. Pillar pages are marketing work, not a division, and folding them
 * in would make "every division exactly once" a claim about two things.
 *
 * Writing work is counted honestly -- a hub page plus its spokes, stated in
 * the detail line, so nobody reads one row as one afternoon.
 */
export function contentPillarMilestoneRows(
  pillars: readonly ContentPillar[] = CONTENT_PILLARS
): MilestoneSeedRow[] {
  return pillars.map((pillar, index) => ({
    title: pillar.title,
    summary: pillar.rationale,
    detail: [
      `Audience: ${pillar.audience}.`,
      `Target query: ${pillar.targetKeyword}.`,
      `${pillar.spokes.length + 1} pages (hub plus ${pillar.spokes.length} in the cluster).`,
      `Planned at ${pillar.plannedPath}; not published yet.`,
    ].join(' '),
    // The registry says PLANNED or PUBLISHED and the page needs a
    // MilestoneStatus. Nothing here invents a middle state: only a pillar the
    // registry marks IN_PROGRESS gets the progress bar, and at 0 until a
    // human sets it in the back office.
    status:
      pillar.status === 'PUBLISHED'
        ? 'COMPLETED'
        : pillar.status === 'IN_PROGRESS'
          ? 'IN_PROGRESS'
          : 'PLANNED',
    period: PILLAR_PERIOD,
    progress: 0,
    sortOrder: index,
    isPublished: true,
  }))
}

/**
 * Everything the seed writes, in the order the page will show it.
 *
 * sortOrder is renumbered across both sets for the reason the division rows
 * already carry: the page orders by targetDate then sortOrder, no row here has
 * a date, so two sequences each starting at 0 would interleave the content
 * pillars into Version 1.0. Pillars come last because they are the only rows
 * that are not product delivery.
 */
export function milestoneSeedRows(): MilestoneSeedRow[] {
  return [...roadmapMilestoneRows(), ...contentPillarMilestoneRows()].map((row, index) => ({
    ...row,
    sortOrder: index,
  }))
}
