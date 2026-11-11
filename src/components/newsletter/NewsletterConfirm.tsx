'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Loader2, MailCheck } from 'lucide-react'

/**
 * The button on /newsletter/confirm.
 *
 * Confirmation is a click, not the page load: mail scanners open every link
 * in a message, and a page that subscribed on load would confirm addresses
 * nobody chose to confirm. See src/app/api/newsletter/confirm/route.ts.
 */
export function NewsletterConfirm({ token }: { token: string }) {
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'error'>('idle')
  const [error, setError] = useState('')

  async function confirm() {
    setState('working')
    setError('')
    try {
      const res = await fetch('/api/newsletter/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Something went wrong. Please try again.')
        setState('error')
        return
      }
      setState('done')
    } catch {
      setError('Something went wrong. Please try again.')
      setState('error')
    }
  }

  if (state === 'done') {
    return (
      <div className="text-center">
        <MailCheck className="mx-auto mb-4 h-10 w-10 text-plum-700" />
        <h1 className="text-2xl font-serif font-bold text-plum-800">You are subscribed</h1>
        <p className="mt-3 text-gray-600">
          Thank you. Updates will arrive from MyVow, and every one has a one-click unsubscribe link.
        </p>
        <Link href="/" className="mt-6 inline-block text-sm font-semibold text-plum-700 underline">
          Back to MyVow
        </Link>
      </div>
    )
  }

  return (
    <div className="text-center">
      <h1 className="text-2xl font-serif font-bold text-plum-800">Confirm your subscription</h1>
      <p className="mt-3 text-gray-600">
        One click and you will receive MyVow updates on our programs, events and stories of restoration.
      </p>
      <button
        type="button"
        onClick={confirm}
        disabled={state === 'working' || !token}
        className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-plum-700 px-6 py-3 text-sm font-semibold text-white hover:bg-plum-800 disabled:opacity-60"
      >
        {state === 'working' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Yes, subscribe me
      </button>
      {state === 'error' && <p className="mt-4 text-sm text-red-700" role="alert">{error}</p>}
      {!token && (
        <p className="mt-4 text-sm text-red-700" role="alert">
          This link is incomplete. Please use the button in the email we sent you.
        </p>
      )}
    </div>
  )
}
