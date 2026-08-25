'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Cap CAPTCHA widget — self-hosted, open source, no third-party tracking.
 *
 * The widget requests a proof-of-work challenge from /api/cap/challenge,
 * solves it in a WebAssembly worker, redeems it at /api/cap/redeem, and hands
 * us the resulting token. Nothing leaves this origin.
 *
 * The token is single-use and is verified server-side before any protected
 * action runs — the widget alone provides no protection.
 *
 * When CAP_SECRET is unset (local development) the probe reports the captcha
 * as unavailable, the widget is not mounted, and `onUnavailable` lets the form
 * stay submittable. The server remains the authority: it skips verification in
 * development and refuses outright in production.
 */

const CAP_ENDPOINT = '/api/cap/'

interface CapCaptchaProps {
  /** Fired with the token on success, or '' when it expires or errors. */
  onChange: (token: string) => void
  /** Fired once with true when the captcha service is not configured. */
  onUnavailable?: (unavailable: boolean) => void
  className?: string
}

export function CapCaptcha({ onChange, onUnavailable, className }: CapCaptchaProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const widgetRef = useRef<HTMLElement | null>(null)
  const [status, setStatus] = useState<'checking' | 'ready' | 'unavailable'>('checking')

  // Keep the newest callbacks without tearing down the widget.
  const onChangeRef = useRef(onChange)
  const onUnavailableRef = useRef(onUnavailable)
  useEffect(() => {
    onChangeRef.current = onChange
    onUnavailableRef.current = onUnavailable
  }, [onChange, onUnavailable])

  useEffect(() => {
    let cancelled = false

    ;(async () => {
      // Ask whether the captcha service is configured before mounting.
      let configured = false
      try {
        const res = await fetch('/api/cap/challenge', { method: 'GET' })
        const data = await res.json().catch(() => ({ configured: false }))
        configured = Boolean(data.configured)
      } catch {
        configured = false
      }

      if (cancelled) return

      if (!configured) {
        setStatus('unavailable')
        onUnavailableRef.current?.(true)
        return
      }

      const host = hostRef.current
      if (!host || widgetRef.current) return

      try {
        // The widget package registers the <cap-widget> custom element as a
        // side effect and touches `window`, so it is browser-only.
        await import('@cap.js/widget')
        if (cancelled || !hostRef.current || widgetRef.current) return

        const widget = document.createElement('cap-widget')
        widget.setAttribute('data-cap-api-endpoint', CAP_ENDPOINT)

        widget.addEventListener('solve', (event: Event) => {
          const detail = (event as CustomEvent<{ token?: string }>).detail
          onChangeRef.current(detail?.token ?? '')
        })
        widget.addEventListener('expired', () => onChangeRef.current(''))
        widget.addEventListener('reset', () => onChangeRef.current(''))
        widget.addEventListener('error', (event: Event) => {
          const detail = (event as CustomEvent<{ message?: string }>).detail
          console.error('[cap] widget error', detail?.message ?? event)
          onChangeRef.current('')
        })

        hostRef.current.appendChild(widget)
        widgetRef.current = widget
        setStatus('ready')
      } catch (err) {
        console.error('[cap] failed to load the widget', err)
        if (!cancelled) {
          setStatus('unavailable')
          onUnavailableRef.current?.(true)
        }
      }
    })()

    return () => {
      cancelled = true
      if (widgetRef.current) {
        widgetRef.current.remove()
        widgetRef.current = null
      }
    }
  }, [])

  if (status === 'unavailable') {
    // Deliberately quiet: the server still decides whether to accept the
    // request, so there is nothing actionable for the visitor here.
    return null
  }

  return <div ref={hostRef} className={className} />
}

/** Ask the mounted widget to start over after a failed submission. */
export function resetCap() {
  try {
    const widget = document.querySelector('cap-widget') as
      | (HTMLElement & { reset?: () => void })
      | null
    widget?.reset?.()
  } catch {
    /* widget not mounted — nothing to reset */
  }
}
