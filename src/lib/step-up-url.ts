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

/** The query that tells a page "a step-up just finished, reopen what it closed". */
export const RESUME_PARAM = 'resume'
export const RESUME_UNLOCK = 'unlock'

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
 * `pathname` with the marker that asks the page it names to reopen the
 * conversations a safety lock closed, once the member is back with a fresh
 * code. The page does the reopening on the server and then redirects to the
 * clean path, so the marker is spent by being read.
 */
export function resumeUnlockPath(pathname: string): string {
  const safe = safeCallbackPath(pathname, '/')
  return `${safe}?${RESUME_PARAM}=${RESUME_UNLOCK}`
}
