import { expect, test } from '@playwright/test'
import { KEY_PAGES, PUBLIC_PAGES } from '../e2e/public-pages'

/**
 * Navigation timing budgets, measured in a real browser on every push.
 *
 * Budgets are for a cold CI runner talking to a server on the same machine,
 * so they test the app (server render time, bundle size, blocking work), not
 * the network. Lighthouse runs alongside this in CI for Core Web Vitals.
 *
 *   TTFB          < 800 ms  server render time
 *   DOM ready     < 2.5 s   key pages; 4 s for the rest
 *   Full load     < 5 s
 *   JS shipped    < 600 KB  compressed, per page
 */
const BUDGET = {
  ttfb: 800,
  domReadyKey: 2_500,
  domReady: 4_000,
  load: 5_000,
  jsKb: 600,
}

for (const path of PUBLIC_PAGES) {
  test(`${path} is fast`, async ({ page }) => {
    // Warm the route once so first-hit compilation or cache fill is not counted.
    await page.goto(path, { waitUntil: 'load' })

    let jsBytes = 0
    page.on('response', async (res) => {
      if (res.request().resourceType() === 'script') {
        const len = Number(res.headers()['content-length'] ?? 0)
        jsBytes += len
      }
    })
    await page.goto(path, { waitUntil: 'load' })

    const t = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
      return {
        ttfb: nav.responseStart - nav.requestStart,
        domReady: nav.domContentLoadedEventEnd - nav.startTime,
        load: nav.loadEventEnd - nav.startTime,
      }
    })

    test.info().annotations.push({
      type: 'timing',
      description: `${path} ttfb=${Math.round(t.ttfb)}ms dom=${Math.round(t.domReady)}ms load=${Math.round(t.load)}ms js=${Math.round(jsBytes / 1024)}KB`,
    })

    const isKey = (KEY_PAGES as readonly string[]).includes(path)
    expect(t.ttfb, 'TTFB').toBeLessThan(BUDGET.ttfb)
    expect(t.domReady, 'DOM ready').toBeLessThan(isKey ? BUDGET.domReadyKey : BUDGET.domReady)
    expect(t.load, 'load').toBeLessThan(BUDGET.load)
    expect(jsBytes / 1024, 'JS KB').toBeLessThan(BUDGET.jsKb)
  })
}
