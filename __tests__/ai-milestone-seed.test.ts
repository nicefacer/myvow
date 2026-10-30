import { DIVISIONS } from '@/lib/divisions/registry'
import { MILESTONES } from '@/lib/roadmap-content'
import { roadmapMilestoneRows } from '@/lib/ai-milestone-seed'

/**
 * The seed behind `npm run milestones:seed`.
 *
 * These assertions are about the investor-facing page, not about the mapping
 * being pretty: a division dropped on the floor, a status that claims more
 * than the registry does, or a row the back office would refuse all show up
 * here rather than in front of an investor.
 */
describe('roadmapMilestoneRows', () => {
  const rows = roadmapMilestoneRows()

  it('emits one row per division', () => {
    expect(rows).toHaveLength(DIVISIONS.length)
  })

  // A division added to the registry but never listed in MILESTONES would
  // otherwise be silently missing from the delivery record.
  it('covers every division exactly once', () => {
    const titles = rows.map((r) => r.title).sort()
    expect(titles).toEqual(DIVISIONS.map((d) => d.title).sort())
  })

  it('groups rows under the release that ships them', () => {
    expect(rows[0].period).toBe('Version 1.0 — Launch')
    expect(rows.at(-1)?.period).toBe('Version 5.0 — Final')
  })

  // The page orders by targetDate then sortOrder, and the seed sets no dates.
  // Restarting sortOrder inside each period would therefore interleave the
  // releases on the page; a gapless global sequence is what keeps 1.0 above
  // 5.0 and each period's rows together.
  it('numbers sortOrder globally so periods stay in release order', () => {
    expect(rows.map((r) => r.sortOrder)).toEqual(rows.map((_, i) => i))
  })

  // The registry is the system of record for what exists. The seed must not
  // upgrade a PLANNED division into something an investor reads as delivered.
  it('claims no more than the registry does', () => {
    for (const row of rows) {
      const division = DIVISIONS.find((d) => d.title === row.title)!
      expect(row.status).toBe(division.status === 'LIVE' ? 'COMPLETED' : 'PLANNED')
    }
    expect(rows.filter((r) => r.status === 'COMPLETED')).toHaveLength(
      DIVISIONS.filter((d) => d.status === 'LIVE').length
    )
  })

  // Dates and progress are not in the registry, so the seed invents neither.
  it('invents no dates or progress', () => {
    for (const row of rows) {
      expect(row.progress).toBe(0)
      expect(row).not.toHaveProperty('targetDate')
      expect(row).not.toHaveProperty('completedAt')
    }
  })

  it('publishes every row, since an unpublished one never reaches the page', () => {
    expect(rows.every((r) => r.isPublished)).toBe(true)
  })

  // The same limits the back-office API enforces
  // (src/app/api/admin/ai-milestones/route.ts). A row the seed writes must be
  // one an admin can then edit and save back.
  it('stays inside the limits the back office enforces', () => {
    for (const row of rows) {
      expect(row.title.length).toBeGreaterThan(0)
      expect(row.title.length).toBeLessThanOrEqual(200)
      expect(row.summary.length).toBeGreaterThan(0)
      expect(row.summary.length).toBeLessThanOrEqual(2000)
      expect(row.detail.length).toBeLessThanOrEqual(4000)
      expect(row.period.length).toBeLessThanOrEqual(60)
      expect(row.sortOrder).toBeLessThanOrEqual(9999)
    }
  })

  // Two sources name a version for the same division. If they disagree, one of
  // them is wrong and the page would file a division under the wrong release.
  it('agrees with each division about which version ships it', () => {
    for (const milestone of MILESTONES) {
      for (const id of milestone.divisionIds) {
        const division = DIVISIONS.find((d) => d.id === id)!
        expect(division.version).toBe(milestone.version)
      }
    }
  })

  it('refuses a release that names a division the registry does not have', () => {
    expect(() => roadmapMilestoneRows([{ version: '9.0', name: 'Ghost', divisionIds: ['nope'] }])).toThrow(
      /nope/
    )
  })

  // `schemaExtensions` is a blueprint for something unbuilt, so its label is
  // only true of a planned division. marriage_milestone_ledger shipped in
  // migration 20260914000000; "still needs" beside the delivered division
  // would contradict our own migration history in front of an investor.
  it('does not tell an investor a shipped division is missing its schema', () => {
    for (const row of rows) {
      const division = DIVISIONS.find((d) => d.title === row.title)!
      if (division.status === 'LIVE') {
        expect(row.detail).toContain('Schema: ')
        expect(row.detail).not.toContain('still needs')
      } else {
        expect(row.detail).toContain('Schema it still needs: ')
      }
    }
  })
})
