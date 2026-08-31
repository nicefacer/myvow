'use client'

import { createContext, useContext, useRef, type ReactNode } from 'react'

/**
 * Carries the opening message from the quick-start card to the chat screen
 * for a user who is already signed in, and only for the length of that
 * client-side navigation.
 *
 * This used to go through sessionStorage. What a person types here -- "he hit
 * me last night" -- is the most sensitive sentence in the product, and
 * sessionStorage put it somewhere any injected script could read it, for as
 * long as the tab stayed open.
 *
 * A signed-out user is sent to /register instead, and their text is carried
 * nowhere at all: a registration flow with email verification can take
 * minutes, and holding crisis text in the browser for that whole window to
 * save one retype is not a trade worth making.
 */
const PendingMessageContext = createContext<{
  set: (text: string) => void
  take: () => string | null
} | null>(null)

export function PendingMessageProvider({ children }: { children: ReactNode }) {
  const pending = useRef<string | null>(null)

  const value = {
    set: (text: string) => {
      pending.current = text
    },
    /** Reads once and clears, so a refresh cannot replay it. */
    take: () => {
      const text = pending.current
      pending.current = null
      return text
    },
  }

  return <PendingMessageContext.Provider value={value}>{children}</PendingMessageContext.Provider>
}

/**
 * Returns null outside the provider rather than throwing: the chat screen is
 * reachable directly, and a missing hand-off is the normal case, not an error.
 */
export function usePendingMessage() {
  return useContext(PendingMessageContext)
}
