'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  COOKIE_CHOICE_EVENT,
  COOKIE_CHOICE_KEY,
  clearCookieChoice,
  readCookieChoice,
  writeCookieChoice,
  type CookieChoice,
} from '@/lib/cookie-consent'

export interface CookieChoiceState {
  /** The recorded choice, or null when none has been made. */
  choice: CookieChoice | null
  /**
   * False until the first client read has happened.
   *
   * The choice lives in localStorage, which the server cannot see, so the
   * first render on the server and the first render on the client would
   * disagree if this were read during render. Everything that depends on the
   * choice waits for this rather than guessing, which is why the dialog does
   * not flash on a page whose viewer answered it months ago.
   */
  ready: boolean
  accept: () => void
  decline: () => void
  reset: () => void
}

/**
 * The viewer's cookie choice, kept in step across the dialog, the Cookie
 * Preferences page and the sign-in form.
 *
 * Listens for both the in-tab event and the native cross-tab `storage` event,
 * so answering the dialog in one tab settles it in the others too.
 */
export function useCookieChoice(): CookieChoiceState {
  const [choice, setChoice] = useState<CookieChoice | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setChoice(readCookieChoice())
    setReady(true)

    const sync = () => setChoice(readCookieChoice())
    const onStorage = (event: StorageEvent) => {
      // Null key means the whole store was cleared.
      if (event.key === null || event.key === COOKIE_CHOICE_KEY) sync()
    }

    window.addEventListener(COOKIE_CHOICE_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(COOKIE_CHOICE_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const accept = useCallback(() => writeCookieChoice('accepted'), [])
  const decline = useCallback(() => writeCookieChoice('declined'), [])
  const reset = useCallback(() => clearCookieChoice(), [])

  return { choice, ready, accept, decline, reset }
}
