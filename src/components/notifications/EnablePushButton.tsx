'use client'

import { useCallback, useEffect, useState } from 'react'

const KEY_URL = '/api/notifications/push/key'
const SUBSCRIBE_URL = '/api/notifications/push/subscribe'

/** Standard base64url -> Uint8Array for applicationServerKey. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

type Status = 'checking' | 'unsupported' | 'off' | 'on' | 'busy'

function pushSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window
}

export function EnablePushButton({ className }: { className?: string }) {
  const [status, setStatus] = useState<Status>('checking')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    if (!pushSupported()) {
      setStatus('unsupported')
      return
    }
    ;(async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration()
        const existing = reg ? await reg.pushManager.getSubscription() : null
        if (!cancelled) setStatus(existing ? 'on' : 'off')
      } catch {
        if (!cancelled) setStatus('off')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const enable = useCallback(async () => {
    setError(null)
    setStatus('busy')
    try {
      if (typeof Notification !== 'undefined') {
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') {
          setError('Notifications are blocked in your browser settings. Allow them for this site to enable push.')
          setStatus('off')
          return
        }
      }
      await navigator.serviceWorker.register('/sw.js')
      // Subscribe only once the worker is active; on a first visit the
      // registration returned by register() may still be installing.
      const registration = await navigator.serviceWorker.ready
      const keyRes = await fetch(KEY_URL)
      const { key } = keyRes.ok ? await keyRes.json() : { key: null }
      if (!key) {
        setError('Push notifications are not available right now.')
        setStatus('off')
        return
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key) as BufferSource,
      })
      const res = await fetch(SUBSCRIBE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...subscription.toJSON(), userAgent: navigator.userAgent }),
      })
      if (!res.ok) {
        await subscription.unsubscribe().catch(() => undefined)
        throw new Error('save failed')
      }
      setStatus('on')
    } catch {
      setError('Could not enable push notifications. Please try again.')
      setStatus('off')
    }
  }, [])

  const disable = useCallback(async () => {
    setError(null)
    setStatus('busy')
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const subscription = reg ? await reg.pushManager.getSubscription() : null
      if (subscription) {
        await fetch(SUBSCRIBE_URL, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        })
        await subscription.unsubscribe()
      }
      setStatus('off')
    } catch {
      setError('Could not disable push notifications. Please try again.')
      setStatus('on')
    }
  }, [])

  const base =
    className ??
    'inline-flex items-center rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60'

  let button: React.ReactNode
  if (status === 'unsupported') {
    button = (
      <button type="button" disabled className={base}>
        Notifications not supported on this device
      </button>
    )
  } else if (status === 'on') {
    button = (
      <button type="button" onClick={disable} className={base}>
        Disable push notifications
      </button>
    )
  } else if (status === 'checking') {
    button = (
      <button type="button" disabled className={base}>
        Checking notification status
      </button>
    )
  } else {
    button = (
      <button type="button" onClick={enable} disabled={status !== 'off'} className={base}>
        {status === 'busy' ? 'Working' : 'Enable push notifications'}
      </button>
    )
  }

  return (
    <div>
      {button}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}

export default EnablePushButton
