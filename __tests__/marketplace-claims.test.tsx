/**
 * What the marketplace recruitment copy promises a clinician.
 *
 * This copy is shown to counsellors who then formally accept terms and list a
 * profile, and the badge it describes is read by couples choosing who to trust
 * with their marriage. Four of its claims described things the platform does
 * not have:
 *
 *   - "Every listing carries a verified licence and jurisdiction. Because we
 *     verify before we publish..." Nothing verified anything. An applicant
 *     types a licence state and number into a form; an administrator sets the
 *     application's status to APPROVED, which grants the COACH role. There is
 *     no check against an issuing board and no field recording that a licence
 *     was ever confirmed.
 *   - "Encrypted video and chat, session records held to a clinical
 *     standard..." There is no video anywhere in the codebase and no
 *     session-record model in the schema.
 *   - "Profile views, enquiry-to-booking conversion, retention, and outcome
 *     ratings." Only a 1-5 client rating exists; none of the rest is measured.
 *   - "handoff-ready notes." No handoff or session-note model exists.
 *
 * And two of the four MARKETPLACE_STANDARDS were gates nobody applies: there
 * is no clinical panel, and "encrypted sessions" described the same absent
 * video.
 *
 * These tests keep each of those from coming back, and keep the roadmap marker
 * on the entries that are still partly aspirational.
 */
import { render, screen } from '@testing-library/react'
import fs from 'fs'
import path from 'path'
import {
  MARKETPLACE_BENEFITS,
  MARKETPLACE_STANDARDS,
} from '@/lib/coach-marketplace'
import { MarketplaceSummaryCard } from '@/components/coach/MarketplaceSummaryCard'

const ROOT = process.cwd()

/** Every string a clinician reads from these two constants. */
function allCopy(): string[] {
  return [...MARKETPLACE_BENEFITS.flatMap((b) => [b.title, b.body]), ...MARKETPLACE_STANDARDS]
}

/** Claims withdrawn because nothing in the platform supports them. */
const FORBIDDEN: Array<[string, RegExp]> = [
  ['we verify before we publish', /we\s+verify\s+before\s+we\s+publish/i],
  ['a verified licence', /verified\s+licen[cs]e/i],
  ['encrypted video', /encrypted\s+video/i],
  ['encrypted sessions', /encrypted\s+sessions/i],
  ['session records held to a clinical standard', /session\s+records\s+held/i],
  ['handoff-ready notes', /handoff[\s-]*ready/i],
  ['a clinical panel', /clinical\s+panel/i],
  ['enquiry-to-booking conversion as a thing we show', /conversion,\s*retention/i],
]

describe('marketplace recruitment claims', () => {
  it.each(FORBIDDEN)('never claims "%s"', (_label, pattern) => {
    for (const text of allCopy()) expect(text).not.toMatch(pattern)
  })

  it('carries the withdrawn claims nowhere else under src/ either', () => {
    const offenders: string[] = []
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name)
        if (e.isDirectory()) return walk(full)
        return /\.tsx?$/.test(e.name) ? [full] : []
      })

    for (const file of walk(path.join(ROOT, 'src'))) {
      // Comments are stripped: the constants quote what they replaced, on
      // purpose, so the next person knows why the wording is what it is.
      const code = fs
        .readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
      for (const [label, pattern] of FORBIDDEN) {
        if (pattern.test(code)) offenders.push(`${path.relative(ROOT, file)}: ${label}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('gives every benefit a status, so none can be added unmarked', () => {
    for (const benefit of MARKETPLACE_BENEFITS) {
      expect(['available', 'planned']).toContain(benefit.status)
    }
  })

  it('marks as planned the benefits whose features are not built', () => {
    const planned = MARKETPLACE_BENEFITS.filter((b) => b.status === 'planned').map((b) => b.title)
    // Video and clinical records, a booking calendar and a practice dashboard,
    // and handoff notes. NPI verification is now built, so it is no longer
    // here. If one of these ships, move it to 'available' deliberately -- and
    // this count with it.
    expect(planned).toHaveLength(4)
  })

  it('states the NPI is verified against the registry, not that board standing is', () => {
    const credential = MARKETPLACE_BENEFITS.find((b) => /credential we actually check/i.test(b.title))
    expect(credential).toBeDefined()
    // The real check is claimed...
    expect(credential!.body).toMatch(/verify the NPI you give against the national provider registry/i)
    expect(credential!.status).toBe('available')
    // ...and the boundary is stated, not implied.
    expect(credential!.body).toMatch(/not live board standing/i)
  })

  it('says video and in-platform clinical records are not built', () => {
    const safety = MARKETPLACE_BENEFITS.find((b) => /safety pipeline/i.test(b.title))
    expect(safety).toBeDefined()
    expect(safety!.body).toMatch(/not built yet/i)
  })
})

describe('the condensed card cannot assert more than the long form', () => {
  it('does not tick a benefit that is only partly built', () => {
    const { container } = render(<MarketplaceSummaryCard />)
    const items = Array.from(container.querySelectorAll('li'))
    expect(items).toHaveLength(MARKETPLACE_BENEFITS.length)

    for (const benefit of MARKETPLACE_BENEFITS) {
      const item = items.find((li) => li.textContent?.includes(benefit.title))
      expect({ title: benefit.title, found: Boolean(item) }).toEqual({
        title: benefit.title,
        found: true,
      })
      if (benefit.status === 'planned') {
        expect(item!.textContent).toMatch(/partly on the roadmap/i)
      } else {
        expect(item!.textContent).not.toMatch(/roadmap/i)
      }
    }
  })

  it('states the roadmap marker in text, not by icon colour alone', () => {
    render(<MarketplaceSummaryCard />)
    const planned = MARKETPLACE_BENEFITS.filter((b) => b.status === 'planned')
    expect(screen.getAllByText(/partly on the roadmap/i)).toHaveLength(planned.length)
  })
})
