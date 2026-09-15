'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { purgeChatState } from '@/lib/panic-client'
import { DecoyReadings } from '@/components/chatrestore/DecoyReadings'

/**
 * The safe-room control.
 *
 * Replaces CrisisSOSButton, which was a fixed red pulsing button captioned
 * "Crisis SOS". On a monitored device that announced to an abusive partner
 * exactly what the user was doing -- the opposite of what a safe-room control
 * is for. This is a small, low-contrast gold cross with no caption.
 *
 * Order of operations is the whole design. The decoy renders from state first
 * and blocks on nothing; the network call goes last, unawaited. A swap that
 * waits on a request takes as long as the request, and on a bad connection
 * that is the difference between working and not.
 */
export function PanicAnchor({
  conversationId,
  onPanic,
}: {
  conversationId?: string
  onPanic?: () => void
}) {
  const [panicked, setPanicked] = useState(false)
  const escapes = useRef<number[]>([])
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null)

  const trigger = useCallback(() => {
    // 1. Swap the view. Synchronous, first, unconditional.
    setPanicked(true)
    onPanic?.()

    // 2. Purge anything conversational the device is holding.
    purgeChatState([window.localStorage, window.sessionStorage])
    try {
      indexedDB.deleteDatabase('myvow-chat')
    } catch {
      /* not fatal; the view has already changed */
    }

    // 3. Make the back button useless and blend the document title.
    try {
      document.title = 'Daily Readings & Community Calendar'
      window.history.replaceState({}, '', '/readings')
      window.history.pushState({}, '', '/readings')
    } catch {
      /* not fatal */
    }

    // 4. Only now, the server. keepalive so it survives the navigation.
    void fetch('/api/chatrestore/panic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId }),
      keepalive: true,
    }).catch(() => {})
  }, [conversationId, onPanic])

  // Double-Escape, for someone who cannot look down to aim at a button.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      const now = Date.now()
      escapes.current = [...escapes.current.filter((t) => now - t < 600), now]
      if (escapes.current.length >= 2) trigger()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [trigger])

  // Trap back-button/popstate in panicked state to prevent resurrection
  useEffect(() => {
    if (!panicked) return
    const onPopState = () => {
      window.location.replace('/readings')
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [panicked])

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0]
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() }
  }

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return
    const touch = e.changedTouches[0]
    const deltaX = touch.clientX - touchStartRef.current.x
    const deltaY = touch.clientY - touchStartRef.current.y
    const distance = Math.hypot(deltaX, deltaY)
    const elapsed = Date.now() - touchStartRef.current.time

    // Swipe gesture: moved > 30px within 500ms
    if (distance > 30 && elapsed < 500) {
      trigger()
    }
    touchStartRef.current = null
  }

  if (panicked) return <DecoyReadings />

  return (
    <button
      onClick={trigger}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      // Labelled as what it looks like, not what it does. A screen reader
      // announcing "panic button" in a room with the wrong person in it is the
      // same disclosure the visible caption was.
      aria-label="Daily readings"
      title="Daily readings"
      className="fixed bottom-6 right-6 z-40 rounded-full p-3 text-[#b8963f] opacity-50 transition-opacity hover:opacity-90 active:scale-95"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M10.5 2h3v6h6v3h-6v11h-3V11h-6V8h6V2z" />
      </svg>
    </button>
  )
}
