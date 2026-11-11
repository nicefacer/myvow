/**
 * Accessibility in a real browser: axe-core (WCAG 2.2 A/AA rules, colour
 * contrast included -- the one thing jsdom unit tests cannot measure) and a
 * reflow check, on every public page, at desktop and at phone width.
 *
 * Runs in the e2e stage against a local build and again against staging after
 * every deploy (see .github/workflows/pipeline.yml), so a contrast or reflow
 * regression is caught on the real stylesheet and real content.
 *
 * Fails on any violation axe rates "serious" or "critical"; "moderate" and
 * "minor" are printed so they stay visible without blocking a release.
 */
import { readFileSync } from 'fs'
import { test, expect, type Page } from '@playwright/test'
import { PUBLIC_PAGES } from './public-pages'

const AXE_SOURCE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

type AxeResult = {
  violations: { id: string; impact: string | null; help: string; nodes: { target: string[]; failureSummary?: string }[] }[]
}

async function runAxe(page: Page): Promise<AxeResult> {
  await page.addScriptTag({ content: AXE_SOURCE })
  return page.evaluate(
    async (tags) =>
      (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<AxeResult> } }).axe.run(document, {
        runOnly: { type: 'tag', values: tags },
        resultTypes: ['violations'],
      }),
    WCAG_TAGS,
  )
}

function describeViolations(result: AxeResult, impacts: string[]) {
  return result.violations
    .filter((v) => impacts.includes(v.impact ?? ''))
    .map((v) => `${v.impact} ${v.id} (${v.help}): ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join(' | ')}${v.nodes.length > 5 ? ` +${v.nodes.length - 5} more` : ''}`)
}

for (const path of PUBLIC_PAGES) {
  test(`a11y ${path}`, async ({ page }, testInfo) => {
    const res = await page.goto(path, { waitUntil: 'networkidle' })
    expect(res?.status(), `${path} should load`).toBeLessThan(400)
    // Let entrance animations settle so contrast is measured on final colours.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForTimeout(300)

    const result = await runAxe(page)
    const minor = describeViolations(result, ['moderate', 'minor'])
    if (minor.length) testInfo.annotations.push({ type: 'a11y-minor', description: minor.join('\n') })
    expect(describeViolations(result, ['serious', 'critical']), `axe on ${path}`).toEqual([])

    // WCAG 1.4.10 Reflow: nothing pokes past the viewport. html/body clip
    // horizontal overflow, so scrollWidth would hide it -- look for elements
    // whose box crosses the right edge without a scrolling/clipping ancestor.
    const overflowing = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth
      const out: string[] = []
      const clipped = (el: Element) => {
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX
          if (o !== 'visible') return true
        }
        return false
      }
      for (const el of Array.from(document.body.querySelectorAll('*'))) {
        const cs = getComputedStyle(el)
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0 || r.width <= 1) continue
        if (r.right > vw + 1 && !clipped(el)) {
          const id = el.id ? `#${el.id}` : ''
          const cls = typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}` : ''
          out.push(`${el.tagName.toLowerCase()}${id}${cls} (right ${Math.round(r.right)} > ${vw})`)
        }
        if (out.length >= 10) break
      }
      return out
    })
    expect(overflowing, `${path} has content wider than the screen`).toEqual([])
  })
}
