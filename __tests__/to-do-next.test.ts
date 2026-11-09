/**
 * @jest-environment node
 */

/**
 * The To Do NEXT register, and the four ways a page like this goes wrong.
 *
 * 1. A card whose file is not there. The register is the only thing the page
 *    and the download route read, so a row naming a missing file is a download
 *    button that 404s for every administrator.
 *
 * 2. The documents drifting into public/. Phase 3 carries proposed prices and
 *    claims not yet audited against the code; the pillar research is the
 *    content plan. Under public/ either is fetchable by anyone who guesses the
 *    filename, with no session involved, which is the one mistake here that
 *    would actually cost something.
 *
 * 3. The download route losing its admin gate, or starting to take a filename
 *    from the request instead of from the register.
 *
 * 4. The standalone build shipping the page without the documents. They are
 *    markdown read at request time, so nothing in the import graph points at
 *    them and only next.config.js's tracing list gets them into the container.
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { PLANNED_WORK, TO_DO_NEXT_DIR, findPlannedWork, plannedWorkSize } from '@/lib/to-do-next'

const ROOT = join(__dirname, '..')
const source = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

describe('the planned-work register', () => {
  it('lists no duplicate slug, file or title', () => {
    const slugs = PLANNED_WORK.map((doc) => doc.slug)
    const files = PLANNED_WORK.map((doc) => doc.file)
    const titles = PLANNED_WORK.map((doc) => doc.title)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(new Set(files).size).toBe(files.length)
    expect(new Set(titles).size).toBe(titles.length)
  })

  it('uses url-safe slugs and plain filenames', () => {
    for (const doc of PLANNED_WORK) {
      expect(doc.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      // No separator and no traversal: the route joins this onto the docs
      // directory, and the register is what keeps that join inside it.
      expect(doc.file).toMatch(/^[A-Za-z0-9._-]+\.md$/)
      expect(doc.downloadName).toMatch(/^[A-Za-z0-9._-]+\.md$/)
    }
  })

  it('names a file that exists and is not empty', async () => {
    for (const doc of PLANNED_WORK) {
      const file = join(TO_DO_NEXT_DIR, doc.file)
      expect(existsSync(file)).toBe(true)
      expect(statSync(file).size).toBeGreaterThan(0)

      const size = await plannedWorkSize(doc)
      expect(size).not.toBeNull()
      expect(size!.words).toBeGreaterThan(100)
    }
  })

  it('fills every field the card renders', () => {
    for (const doc of PLANNED_WORK) {
      // A card with an empty "what it decides" or "next step" reads as a
      // document nobody owns, which is how a shelf replaces a queue.
      expect(doc.title.length).toBeGreaterThan(3)
      expect(doc.kicker.length).toBeGreaterThan(3)
      expect(doc.dated.length).toBeGreaterThan(3)
      expect(doc.summary.length).toBeGreaterThan(40)
      expect(doc.decides.length).toBeGreaterThan(40)
      expect(doc.nextStep.length).toBeGreaterThan(40)
      expect(doc.contents.length).toBeGreaterThan(2)
      for (const item of doc.contents) expect(item.trim().length).toBeGreaterThan(5)
    }
  })

  it('resolves a slug it lists and nothing else', () => {
    for (const doc of PLANNED_WORK) {
      expect(findPlannedWork(doc.slug)).toBe(doc)
    }
    expect(findPlannedWork('../../package')).toBeUndefined()
    expect(findPlannedWork('')).toBeUndefined()
  })

  it('carries the three documents this page was built for', () => {
    expect(PLANNED_WORK.map((doc) => doc.slug)).toEqual(
      expect.arrayContaining([
        'myvow-first-paid-customers-playbook',
        'myvow-pillar-content',
        'myvow-phase-3',
      ])
    )
  })

  it('puts the nearest action first', () => {
    // The order is the editorial claim this page makes: the model training is
    // the work in hand, the playbook is this month's, Phase 3 is a year-long
    // proposal nobody has approved. A later row inserted at the top would
    // quietly change what the page says is being worked on.
    expect(PLANNED_WORK[0].slug).toBe('chatrestore-training-data-research')
    expect(PLANNED_WORK[PLANNED_WORK.length - 1].slug).toBe('myvow-phase-3')
  })
})

describe('where the documents live', () => {
  it('keeps every one of them out of public/', () => {
    const inPublic = readdirSync(join(ROOT, 'public'), { recursive: true }) as string[]
    const names = new Set(
      inPublic.map((entry) => entry.toString().split(/[\\/]/).pop()?.toLowerCase())
    )
    for (const doc of PLANNED_WORK) {
      expect(names.has(doc.file.toLowerCase())).toBe(false)
      expect(names.has(doc.downloadName.toLowerCase())).toBe(false)
    }
  })

  it('keeps them tracked, against a .gitignore that drops every other *.md', () => {
    // Without the exception the files exist only on the machine that added
    // them: the page deploys with a download button per row and nothing behind
    // any of them, and git status never mentions it.
    expect(source('.gitignore')).toContain('!docs/to-do-next/*.md')
  })

  it('ships them with the standalone build', () => {
    // Without these entries the container has the page and none of the files.
    const config = source('next.config.js')
    expect(config).toContain('outputFileTracingIncludes')
    expect(config).toContain("'/admin/to-do-next': ['./docs/to-do-next/**']")
    expect(config).toContain("'/api/admin/to-do-next/[slug]': ['./docs/to-do-next/**']")
  })
})

describe('the download route', () => {
  const route = () => source('src/app/api/admin/to-do-next/[slug]/route.ts')

  it('admits administrators only', () => {
    const text = route()
    expect(text).toContain("const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']")
    expect(text).toContain('ADMIN_ROLES.includes(role)')
    expect(text).toContain('status: 401')
  })

  it('takes the filename from the register, never from the request', () => {
    const text = route()
    expect(text).toContain('findPlannedWork(slug)')
    // The slug is used to look a row up and for nothing else; the bytes come
    // from readPlannedWork, which joins the row's own filename.
    expect(text).toContain('readPlannedWork(doc)')
    expect(text).not.toMatch(/join\([^)]*slug/)
  })

  it('answers as a download and is not cached in shared caches', () => {
    const text = route()
    expect(text).toContain('Content-Disposition')
    expect(text).toContain('attachment')
    expect(text).toContain('private, no-store')
  })
})

describe('the page', () => {
  it('is reachable from the admin sidebar and the dashboard', () => {
    expect(source('src/components/layout/AdminShell.tsx')).toContain("href: '/admin/to-do-next'")
    expect(source('src/app/admin/page.tsx')).toContain("href: '/admin/to-do-next'")
  })

  it('renders from the register rather than its own copy of the list', () => {
    const page = source('src/app/admin/to-do-next/page.tsx')
    expect(page).toContain("from '@/lib/to-do-next'")
    expect(page).toContain('PLANNED_WORK.map')
    for (const doc of PLANNED_WORK) {
      expect(page).not.toContain(doc.title)
    }
  })

  it('is not offered to staff or ambassadors by the admin-page registry', () => {
    // Internal strategy drafts. Granting this page is a decision, and today it
    // is not one that has been made, so the ADMIN floor in the middleware is
    // what holds -- which is true exactly while it stays out of the registry.
    const registry = source('src/lib/admin-pages/registry.ts')
    expect(registry).not.toContain('to-do-next')
  })
})
