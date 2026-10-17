/**
 * Where a signed-in member is sent to re-confirm with a fresh code before a
 * safety gate reopens, and how she comes back.
 *
 * Pure and dependency-free so the client (the crisis screen) and the server
 * (the chat page's redirect) build the same URL the same way. The `next`
 * marker is always made by encodeNext, never by hand and never a readable
 * path: the gate URL must not announce where it is about to send her.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { encodeNext, safeCallbackPath } from '@/lib/callback-url'

/** The code page, in the mode that never consults a remembered browser. */
const STEP_UP_GATE = '/auth/verify?purpose=step-up'

/**
 * The step-up gate, returning to `returnTo` when the code is accepted. An
 * unsafe `returnTo` yields the gate with no marker, which falls back to the
 * welcome page rather than to anywhere off this origin.
 */
export function stepUpUrl(returnTo: string): string {
  const next = encodeNext(returnTo)
  return next ? `${STEP_UP_GATE}&next=${next}` : STEP_UP_GATE
}

/**
 * The server-side reopening step a step-up returns through. It is an API route
 * rather than a query on the page because the crisis screen is mounted on six
 * different pages (the dashboards, the coach portal, the chatrestore host's
 * workspace), and only a shared path is served the same way on every host.
 */
export const RESUME_ENDPOINT = '/api/chatrestore/resume'

/**
 * Where the step-up gate should send the member so that, with a fresh code in
 * hand, the server reopens what a safety lock closed and then returns her to
 * `pathname`.
 *
 * Nothing here unlocks anything: it is only an address. The route behind it
 * decides from the stamp on the member's own row, so a hand-built or stale URL
 * reopens nothing a code has not earned. `pathname` is validated again on the
 * far side; an unsafe one falls back to the site root.
 */
export function resumeUnlockPath(pathname: string): string {
  const safe = safeCallbackPath(pathname, '/')
  return `${RESUME_ENDPOINT}?to=${encodeURIComponent(safe)}`
}
