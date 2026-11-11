/**
 * The viewer's cookie choice, and the one thing it actually controls.
 *
 * The honest problem this has to solve: MyVow sets no analytics, advertising
 * or cross-site tracking cookie, so a conventional consent manager here would
 * have had nothing behind its switches. A dialog whose Decline button changes
 * nothing is worse than no dialog, because the viewer believes they have
 * exercised a choice.
 *
 * So Decline is wired to the one genuinely optional cookie in the product: the
 * trusted-device cookie (`myvow_device`, see src/lib/trusted-device.ts), which
 * remembers a browser so sign-in can skip the emailed code. Declining means
 * LoginForm never offers the box that sets it, so the cookie is never minted.
 * Accepting means the box is offered -- and still unticked by default, because
 * consenting to a category is not the same as asking for the cookie.
 *
 * What Decline deliberately does NOT do is block the session and CSRF cookies.
 * It cannot: they are how the site knows the next request is still you, and
 * without them sign-in does not work at all. The dialog says so rather than
 * pretending to offer a choice that would brick the product.
 *
 * Stored in localStorage rather than in a cookie, for two reasons. Recording a
 * refusal of cookies by setting a cookie is a poor joke, and localStorage is
 * per-origin, which means the choice is per browser and per site -- a viewer
 * on chatrestore.<host> is asked separately from one on the main domain. That
 * is a real limitation and the Cookie Preferences page states it rather than
 * leaving the viewer to discover it.
 *
 * Every accessor is guarded. In a private window, with site data blocked, in a
 * preview or during a thumbnail capture, the read can come back empty or the
 * accessor can throw; none of that may break a page, and an unreadable store
 * is treated as "not yet chosen".
 */

export type CookieChoice = 'accepted' | 'declined'

/** Prefixed so it is obviously ours in a browser's storage inspector. */
export const COOKIE_CHOICE_KEY = 'myvow_cookie_choice'

/**
 * Dispatched on `window` when the choice changes in THIS tab.
 *
 * The native `storage` event only fires in other tabs, so without this the
 * dialog would set the choice and the Cookie Preferences page sitting behind
 * it would go on showing the old one until a reload.
 */
export const COOKIE_CHOICE_EVENT = 'myvow:cookie-choice'

function isChoice(value: string | null): value is CookieChoice {
  return value === 'accepted' || value === 'declined'
}

/** The recorded choice, or null when none has been made or the store is unreadable. */
export function readCookieChoice(): CookieChoice | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(COOKIE_CHOICE_KEY)
    return isChoice(raw) ? raw : null
  } catch {
    return null
  }
}

/** Records the choice and tells this tab about it. */
export function writeCookieChoice(choice: CookieChoice): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(COOKIE_CHOICE_KEY, choice)
  } catch {
    // Unwritable store: the choice holds for this page view and the dialog
    // will ask again next time. Better than throwing inside a click handler.
  }
  window.dispatchEvent(new CustomEvent(COOKIE_CHOICE_EVENT, { detail: choice }))
}

/** Forgets the choice, so the dialog asks again. */
export function clearCookieChoice(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(COOKIE_CHOICE_KEY)
  } catch {
    /* nothing to do */
  }
  window.dispatchEvent(new CustomEvent(COOKIE_CHOICE_EVENT, { detail: null }))
}

/**
 * Whether the optional trusted-device cookie may be set.
 *
 * Undecided counts as NOT allowed. A viewer who has not answered the dialog
 * has not consented, and offering them the box while the dialog is still up
 * asking would make the dialog decorative.
 */
export function optionalCookiesAllowed(): boolean {
  return readCookieChoice() === 'accepted'
}
