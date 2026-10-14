'use client'

import { useEffect } from 'react'

/**
 * Counts clicks on a storefront's tagged buttons and links (spec 6.1,
 * SECTION_CLICK). Any element with `data-track="<key>"` is counted when
 * clicked; nothing else is. Sends only the handle and that key -- no page
 * text, no position on screen, nothing about the visitor.
 *
 * sendBeacon so a click that navigates away is still counted; fetch with
 * keepalive where the browser lacks it. Failures are ignored by design.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function StorefrontClickTracker({ handle }: { handle: string }) {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const el = (event.target as Element | null)?.closest?.('[data-track]')
      const target = el?.getAttribute('data-track')
      if (!target) return
      const body = JSON.stringify({ handle, target })
      try {
        if (navigator.sendBeacon) {
          navigator.sendBeacon('/api/coach/storefront-events', new Blob([body], { type: 'application/json' }))
        } else {
          void fetch('/api/coach/storefront-events', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: true,
          }).catch(() => {})
        }
      } catch {
        // A lost count is not worth disturbing the visitor over.
      }
    }
    document.addEventListener('click', onClick, { capture: true })
    return () => document.removeEventListener('click', onClick, { capture: true })
  }, [handle])
  return null
}
