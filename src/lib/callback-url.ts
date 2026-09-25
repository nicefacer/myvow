/**
 * Where a gate may send a member after they finish the step it stopped them
 * for.
 *
 * The clinical gates push a member to a page they did not ask for, carrying
 * where they were going in a query parameter. That is the shape of a phishing
 * link: a real URL on the real domain, which bounces somewhere else the moment
 * the member presses the button the page told them to press. The bounce is the
 * payload, and by then it has already borrowed our credibility.
 *
 * So the parameter is never treated as a URL. It is a path on this origin, or
 * it is the fallback -- no scheme, no authority, nothing a browser could read
 * as another host.
 */

/** Anything a browser strips or normalises before parsing. */
const UNSAFE_CHARACTERS = /[\s\x00-\x1f\x7f\\]/

/**
 * The callback path to use, or `fallback` if the value cannot be trusted.
 *
 * Deliberately a whitelist of one shape rather than a blacklist of attacks:
 * one leading slash, a second character that is not a slash, and no character
 * a browser would strip or rewrite on the way to parsing. `//evil.com` and
 * `/\evil.com` both mean "another origin" once a browser is done with them,
 * and `https://evil.com` never looked like a path in the first place.
 *
 * Idempotent: what it returns always passes its own check, so a caller that
 * validates again cannot disagree with it.
 */
export function safeCallbackPath(
  raw: string | null | undefined,
  fallback: string
): string {
  if (typeof raw !== 'string') return fallback
  if (!raw.startsWith('/')) return fallback
  // `//host` is protocol-relative and goes to another origin. The backslash
  // case is the same attack: a browser normalises it to a forward slash in the
  // authority position, so `/\host` is `//host`. The backslash is refused
  // anywhere in the value by UNSAFE_CHARACTERS below, but the second character
  // is checked explicitly because that is the position that decides the
  // origin.
  if (raw.length > 1 && (raw[1] === '/' || raw[1] === '\\')) return fallback
  if (UNSAFE_CHARACTERS.test(raw)) return fallback
  return raw
}

/**
 * A callback path encoded for use in a query string.
 *
 * Validated before it is encoded, so an unsafe value becomes the fallback
 * rather than an encoded attack that decodes back into one on the far side.
 */
export function callbackQuery(raw: string | null | undefined, fallback: string): string {
  return encodeURIComponent(safeCallbackPath(raw, fallback))
}
