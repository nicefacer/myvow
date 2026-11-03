/**
 * @jest-environment node
 */

/**
 * Every address in lib/notifications/links.ts points at a page that exists.
 *
 * The link table is hand-maintained, and a wrong entry fails silently: the
 * notice is delivered, looks right in the bell, and 404s when somebody clicks
 * it. Nothing else catches that -- the module is pure, so typecheck and lint
 * both pass on a path that was renamed or never built. `AREAS[ADMIN].boosting`
 * read `/admin/boosting` for exactly this reason while the real page was
 * `/admin/boost-pricing`.
 *
 * This walks the App Router on disk rather than mocking it, so a page that is
 * moved or deleted turns this test red in the same commit.
 */
import { existsSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ALERT_ROLES } from '@/lib/notifications/events'
import { dashboardHome, dashboardLink, notificationsHref } from '@/lib/notifications/links'
import { ALERTS } from '@/lib/notifications/events'

const APP = join(process.cwd(), 'src', 'app')
const PAGE_FILES = ['page.tsx', 'page.ts', 'page.jsx', 'page.js']

/**
 * True when `href` is served by a page on disk, either directly or inside a
 * route group -- `/programs` lives at `src/app/(main)/programs`, and the group
 * name is not part of the URL.
 */
function pageExists(href: string): boolean {
  const rel = href.replace(/^\//, '')
  if (PAGE_FILES.some((f) => existsSync(join(APP, rel, f)))) return true
  for (const group of ['(main)', '(auth)', '(marketing)']) {
    if (PAGE_FILES.some((f) => existsSync(join(APP, group, rel, f)))) return true
  }
  return false
}

describe('every notification address is a page that exists', () => {
  it('resolves every literal path in the link table', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'lib', 'notifications', 'links.ts'), 'utf8')
    const paths = Array.from(new Set(source.match(/'\/[a-z0-9/\-()]*'/g) ?? [])).map((m) => m.slice(1, -1))
    expect(paths.length).toBeGreaterThan(20)
    const dead = paths.filter((p) => p !== '/' && !pageExists(p))
    expect(dead).toEqual([])
  })

  it('resolves every role home and notification centre', () => {
    for (const role of ALERT_ROLES) {
      expect(pageExists(dashboardHome(role))).toBe(true)
      expect(pageExists(notificationsHref(role))).toBe(true)
    }
  })

  it('resolves the landing page of every alert, for every audience', () => {
    const dead: string[] = []
    for (const alert of ALERTS) {
      for (const role of alert.audiences) {
        const href = dashboardLink(role, alert.area)
        if (!pageExists(href)) dead.push(`${alert.key} (${role}) -> ${href}`)
      }
    }
    expect(dead).toEqual([])
  })
})
