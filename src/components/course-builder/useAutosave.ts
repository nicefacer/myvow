'use client'

/**
 * Debounced autosave for one editable value.
 *
 * `schedule(value)` marks it dirty and saves after a quiet period; `flush()`
 * saves immediately (used when the coach switches to another item, so an
 * edit is never lost by navigating away inside the builder). Status drives
 * the "Saving... / Saved / Not saved" indicator.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'

export function useAutosave<T>(save: (value: T) => Promise<void>, delayMs = 1200) {
  const [status, setStatus] = useState<SaveStatus>('idle')
  const pending = useRef<{ value: T } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveRef = useRef(save)
  saveRef.current = save

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    const next = pending.current
    if (!next) return
    pending.current = null
    setStatus('saving')
    try {
      await saveRef.current(next.value)
      // A newer edit may have arrived while this one was in flight.
      setStatus(pending.current ? 'dirty' : 'saved')
    } catch {
      setStatus('error')
    }
  }, [])

  const schedule = useCallback(
    (value: T) => {
      pending.current = { value }
      setStatus('dirty')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), delayMs)
    },
    [delayMs, flush]
  )

  // Warn before leaving the page with unsaved work.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pending.current) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  return { status, schedule, flush, hasPending: () => pending.current !== null }
}
