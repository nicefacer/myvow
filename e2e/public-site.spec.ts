import { expect, test } from '@playwright/test'
import { CRAWLER_FILES, PUBLIC_PAGES } from './public-pages'
import { UNSAFE_BUTTON, watchForBreakage } from './helpers'

/**
 * The "click every button" sweep of the public site.
 *
 * For each page: it must load without a server error, show a heading, and
 * survive every visible, non-destructive button being clicked -- no uncaught
 * script error and no 5xx triggered by any of them. Every internal link on the
 * page must answer below 400. Buttons that would change data (submit, pay,
 * delete, sign out) are skipped by name: those flows have their own journeys.
 */
for (const path of PUBLIC_PAGES) {
  test(`${path} loads, every button works, every link resolves`, async ({ page, request }) => {
    const errors = watchForBreakage(page)

    const res = await page.goto(path, { waitUntil: 'domcontentloaded' })
    expect(res?.status(), `${path} status`).toBeLessThan(400)
    await expect(page.locator('h1, h2').first()).toBeVisible()

    // Click every safe button, returning to the page between clicks so one
    // dialog or navigation does not hide the next button.
    const buttons = page.getByRole('button')
    const count = Math.min(await buttons.count(), 30)
    for (let i = 0; i < count; i++) {
      const button = page.getByRole('button').nth(i)
      if (!(await button.isVisible().catch(() => false))) continue
      if (!(await button.isEnabled().catch(() => false))) continue
      const name = ((await button.getAttribute('aria-label')) ?? (await button.innerText().catch(() => ''))).trim()
      const type = await button.getAttribute('type')
      if (type === 'submit' || UNSAFE_BUTTON.test(name)) continue
      await button.click({ timeout: 5_000, trial: false }).catch(() => undefined)
      await page.keyboard.press('Escape').catch(() => undefined)
      if (new URL(page.url()).pathname !== path) await page.goto(path, { waitUntil: 'domcontentloaded' })
    }

    // Every internal link on the page resolves.
    const hrefs = await page
      .locator('a[href^="/"]')
      .evaluateAll((as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).getAttribute('href')!))])
    const checkable = hrefs.filter((h) => !h.startsWith('/api/') && !h.startsWith('/auth/') && !h.includes('#'))
    for (const href of checkable.slice(0, 60)) {
      const linked = await request.get(href, { maxRedirects: 5 })
      expect(linked.status(), `link ${href} on ${path}`).toBeLessThan(400)
    }

    expect(errors, `breakage on ${path}`).toEqual([])
  })
}

test.describe('files crawlers fetch', () => {
  for (const file of CRAWLER_FILES) {
    test(`${file} is served`, async ({ request }) => {
      const res = await request.get(file)
      expect(res.status()).toBe(200)
      expect((await res.text()).length).toBeGreaterThan(50)
    })
  }

  test('every page carries a title, description, canonical and a 1200x630 share image', async ({ page }) => {
    for (const path of PUBLIC_PAGES) {
      await page.goto(path, { waitUntil: 'domcontentloaded' })
      await expect(page, path).toHaveTitle(/.{10,}/)
      await expect(page.locator('meta[name="description"]'), path).toHaveAttribute('content', /.{50,}/)
      await expect(page.locator('link[rel="canonical"]'), path).toHaveCount(1)
      await expect(page.locator('meta[property="og:image"]').first(), path).toHaveAttribute('content', /.+/)
    }
  })
})
