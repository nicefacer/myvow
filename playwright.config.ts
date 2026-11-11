import { defineConfig, devices } from '@playwright/test'

/**
 * Browser tests, in two projects that the pipeline runs as separate stages:
 *
 *   e2e   -- user journeys and the "click every button" sweep of the public
 *            site. Fails on a broken page, a 5xx, a dead internal link or an
 *            uncaught script error.
 *   perf  -- navigation timing budgets per page. Lighthouse and k6 run
 *            alongside it in CI (see .github/workflows/pipeline.yml).
 *
 * BASE_URL points the suite at a running deployment -- staging smoke tests
 * use this. Without it, Playwright starts `npm run start` itself, which needs
 * a production build (`npm run build`) to exist first.
 */
const baseURL = process.env.BASE_URL ?? 'http://localhost:3000'

export default defineConfig({
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'e2e', testDir: './e2e', use: { ...devices['Desktop Chrome'] } },
    { name: 'e2e-mobile', testDir: './e2e', testMatch: /(journeys|a11y)\.spec\.ts/, use: { ...devices['Pixel 7'] } },
    { name: 'perf', testDir: './perf', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run start',
        url: `${baseURL}/api/health`,
        timeout: 120_000,
        reuseExistingServer: !process.env.CI,
      },
})
