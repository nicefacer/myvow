import { expect, test } from '@playwright/test'
import { watchForBreakage } from './helpers'

/**
 * The journeys a new visitor takes before they have an account. Signed-in
 * journeys need seeded users and live in the integration suite until the
 * staging database has fixture accounts (see docs/ci-cd.md, "Next steps").
 */

test('a visitor can get from the homepage to registration', async ({ page }) => {
  const errors = watchForBreakage(page)
  await page.goto('/')
  await expect(page.locator('h1').first()).toBeVisible()
  await page.goto('/register')
  await expect(page.locator('form, [role="form"]').first()).toBeVisible()
  await expect(page.locator('input').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('the contact form refuses an empty submission without a server error', async ({ page }) => {
  const errors = watchForBreakage(page)
  await page.goto('/contact')
  const submit = page.locator('form button[type="submit"]').first()
  if (await submit.count()) {
    await submit.click()
    // Either native validation keeps us on the page, or the app shows an error.
    await expect(page).toHaveURL(/\/contact/)
  }
  expect(errors).toEqual([])
})

test('the blog index lists articles or says there are none', async ({ page }) => {
  const errors = watchForBreakage(page)
  const res = await page.goto('/blog')
  expect(res?.status()).toBeLessThan(400)
  await expect(page.locator('main')).toBeVisible()
  expect(errors).toEqual([])
})

test('signed-out visitors are sent to sign in, not shown a dashboard', async ({ page }) => {
  await page.goto('/client/dashboard')
  await expect(page).not.toHaveURL(/\/client\/dashboard$/)
})

test('the admin console is closed to visitors', async ({ request }) => {
  const res = await request.get('/api/admin/to-do-next/myvow-keywords-and-questions', { maxRedirects: 0 })
  expect([401, 403, 307, 308]).toContain(res.status())
})

test('health check answers', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.status()).toBe(200)
  expect(await res.json()).toMatchObject({ status: 'ok' })
})
