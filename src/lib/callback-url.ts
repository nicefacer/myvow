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

/* ---------------------------------------------------------------------------
 * Opaque step-up marker (`?next=`)
 *
 * The step-up stages (/auth/passkey, /auth/welcome) used to carry the exact
 * destination in a readable query parameter -- so the address bar announced
 * where the flow was about to send you (`?callbackUrl=%2Fcoach%2Fprovider-
 * dashboard`). The final destination is derived server-side from the account's
 * role and host anyway, so the path does not need to be legible in the URL.
 *
 * These helpers replace it with an opaque, reversible token. It is NOT a
 * secret -- decoding needs no key -- but it is not human-legible, and the
 * decoded value is re-validated through safeCallbackPath, so a tampered token
 * can never widen into an off-origin redirect. base64url over UTF-8 bytes,
 * using only globals (btoa/atob, TextEncoder/TextDecoder) that exist in the
 * edge middleware runtime, the browser and Node alike.
 * ------------------------------------------------------------------------- */

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(token: string): Uint8Array {
  const base64 = token.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * Encode a same-origin path into an opaque `next` token, or `''` when there is
 * nothing safe to carry. An empty return means "append no marker" -- the far
 * side then falls back to the role/host destination.
 */
export function encodeNext(raw: string | null | undefined): string {
  const safe = safeCallbackPath(raw, '')
  if (!safe) return ''
  return toBase64Url(new TextEncoder().encode(safe))
}

/**
 * Decode a `next` token back to a same-origin path, or `fallback` if the token
 * is absent, malformed, or decodes to anything safeCallbackPath refuses.
 */
export function decodeNext(token: string | null | undefined, fallback: string): string {
  if (typeof token !== 'string' || token.length === 0) return fallback
  try {
    const decoded = new TextDecoder().decode(fromBase64Url(token))
    return safeCallbackPath(decoded, fallback)
  } catch {
    return fallback
  }
}
