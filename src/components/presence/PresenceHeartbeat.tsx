'use client'

import { useEffect } from 'react'

// Thirty seconds inside a ninety-second presence window (PRESENCE_WINDOW_SECONDS
// in src/lib/presence/presence.ts): one dropped request still leaves two more
// chances before the coach lapses to offline. Do NOT "tidy" this up to 90 --
// that would leave zero margin and she would flicker offline on any hiccup.
const HEARTBEAT_INTERVAL_MS = 30_000

/**
 * Tells the server this coach still has her dashboard open. Renders nothing.
 * The endpoint records only the caller (id from the session), so this can
 * never mark anyone else online.
 */
export function PresenceHeartbeat() {
  useEffect(() => {
    const beat = () => {
      // A failed heartbeat is not something to show a coach; the worst case is
      // that she reads as offline for a moment. Swallow it.
      fetch('/api/presence/heartbeat', { method: 'POST' }).catch(() => {})
    }

    beat()

    // Skip ticks while the tab is hidden so a backgrounded tab does not keep a
    // coach looking available all night.
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') beat()
    }, HEARTBEAT_INTERVAL_MS)

    // Coming back to the tab: announce immediately instead of waiting for the
    // next tick.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') beat()
    }
    document.addEventListener('visibilitychange', onVisibility)

    // Strict Mode mounts, cleans up, and mounts again; this cleanup runs in
    // between, so only one interval and one listener ever survive.
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return null
}

export default PresenceHeartbeat
