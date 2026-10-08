import { safeCallbackPath } from '@/lib/callback-url'

/**
 * A same-origin, path-only `next` value, or null when it cannot be trusted.
 *
 * Used where a visitor is bounced through sign-up/sign-in and should come back
 * to where they were (e.g. a coach storefront booking). Accepts only a value
 * that starts with a single `/`: absolute URLs, protocol-relative `//host`,
 * backslash tricks and anything with a scheme are all refused. Delegates to
 * safeCallbackPath so every redirect gate in the app shares one definition.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  const safe = safeCallbackPath(raw, '')
  return safe === '' ? null : safe
}
