import type { Page } from '@playwright/test'

/**
 * Collects what makes a page "broken" for a visitor while a test runs:
 * uncaught script errors and any response the server answered with a 5xx.
 *
 * Console errors from third parties (an analytics script blocked by the CSP
 * in CI, a font CDN timing out) are not counted -- only errors thrown by our
 * own code, which surface as `pageerror`.
 */
export function watchForBreakage(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`script error: ${err.message}`))
  page.on('response', (res) => {
    const url = new URL(res.url())
    const ours = url.origin === new URL(page.url() || 'http://localhost').origin
    if (ours && res.status() >= 500) errors.push(`${res.status()} from ${url.pathname}`)
  })
  return errors
}

/** Buttons that change data or leave the site are not clicked by the sweep. */
export const UNSAFE_BUTTON = /delete|remove|pay|checkout|purchase|buy|subscribe|sign out|log ?out|submit|send|donate|confirm/i
