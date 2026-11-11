import { DIVISIONS } from '@/lib/divisions/registry'
import { CONTENT_PILLARS, plannedPieceCount } from '@/lib/content-pillars'
import {
  PILLAR_PERIOD,
  contentPillarMilestoneRows,
  milestoneSeedRows,
  roadmapMilestoneRows,
} from '@/lib/ai-milestone-seed'

/**
 * The content pillars half of `npm run milestones:seed`.
 *
 * These are the same kind of assertions as ai-milestone-seed.test.ts and for
 * the same reason: the page is behind a password but it is read by investors,
 * so a row that claims a pillar is written when nothing is written, or a
 * sortOrder that drops the pillars into Version 1.0, has to fail here.
 */
describe('contentPillarMilestoneRows', () => {
  const rows = contentPillarMilestoneRows()

  it('emits one row per pillar', () => {
    expect(rows).toHaveLength(CONTENT_PILLARS.length)
    expect(rows.map((r) => r.title).sort()).toEqual(CONTENT_PILLARS.map((p) => p.title).sort())
  })

  it('groups every pillar under one heading of its own', () => {
    for (const row of rows) expect(row.period).toBe(PILLAR_PERIOD)
    // Not a version heading: these rows are not product delivery, and reading
    // them under "Version 1.0 — Launch" would say they ship with the product.
    expect(PILLAR_PERIOD).not.toMatch(/^Version /)
  })

  // Nothing is written yet. A PLANNED pillar rendered as shipped is a claim
  // against an empty route.
  it('claims no more than the pillar registry does', () => {
    for (const row of rows) {
      const pillar = CONTENT_PILLARS.find((p) => p.title === row.title)!
      if (pillar.status === 'PUBLISHED') expect(row.status).toBe('COMPLETED')
      else if (pillar.status === 'IN_PROGRESS') expect(row.status).toBe('IN_PROGRESS')
      else expect(row.status).toBe('PLANNED')
    }
  })

  it('invents no dates or progress', () => {
    for (const row of rows) {
      expect(row.progress).toBe(0)
      expect(row).not.toHaveProperty('targetDate')
      expect(row).not.toHaveProperty('completedAt')
    }
  })

  // The page prints `detail` verbatim under the summary. A pillar is a hub
  // plus its cluster, and a row that hid the cluster would read as one page.
  it('states the real size of each pillar', () => {
    for (const row of rows) {
      const pillar = CONTENT_PILLARS.find((p) => p.title === row.title)!
      expect(row.detail).toContain(`${pillar.spokes.length + 1} pages`)
      expect(row.detail).toContain(pillar.plannedPath)
      expect(row.detail).toContain(pillar.targetKeyword)
    }
  })

  // Summary is the first line a reader sees. The rationale is written as a
  // reason; a bare keyword string there would read as filler.
  it('summarises with the rationale, not the keyword', () => {
    for (const row of rows) {
      const pillar = CONTENT_PILLARS.find((p) => p.title === row.title)!
      expect(row.summary).toBe(pillar.rationale)
    }
  })
})

describe('milestoneSeedRows', () => {
  const rows = milestoneSeedRows()

  it('writes the divisions and the pillars, and nothing else', () => {
    expect(rows).toHaveLength(DIVISIONS.length + CONTENT_PILLARS.length)
  })

  // The page orders by targetDate then sortOrder and no row here has a date.
  // Two sequences each starting at 0 would interleave the pillars with the
  // releases, which is what this renumbering exists to prevent.
  it('numbers sortOrder globally across both sets', () => {
    expect(rows.map((r) => r.sortOrder)).toEqual(rows.map((_, i) => i))
  })

  it('keeps the pillars after every release', () => {
    const firstPillar = rows.findIndex((r) => r.period === PILLAR_PERIOD)
    expect(firstPillar).toBe(roadmapMilestoneRows().length)
    expect(rows.slice(firstPillar).every((r) => r.period === PILLAR_PERIOD)).toBe(true)
  })

  // Idempotence in the seed script is keyed on title alone, so a pillar titled
  // like a division would make one of them unwritable.
  it('has no title collisions between the two sets', () => {
    const titles = rows.map((r) => r.title)
    expect(new Set(titles).size).toBe(titles.length)
  })
})

describe('plannedPieceCount', () => {
  it('counts each hub and all of its spokes', () => {
    const expected = CONTENT_PILLARS.reduce((n, p) => n + 1 + p.spokes.length, 0)
    expect(plannedPieceCount()).toBe(expected)
  })
})
