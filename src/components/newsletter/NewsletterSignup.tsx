'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Loader2, Mail } from 'lucide-react'

/**
 * The footer's "Stay Connected" form. It used to cancel its own submit and
 * send nothing; it now asks /api/newsletter/subscribe for a confirmation
 * email (double opt-in -- see src/lib/newsletter.ts).
 *
 * The hidden `website` field is a honeypot: people never see it, bots fill it
 * in, and the server quietly drops those submissions.
 */
export function NewsletterSignup() {
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [state, setState] = useState<'idle' | 'working' | 'sent' | 'error'>('idle')
  const [message, setMessage] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState('working')
    setMessage('')
    try {
      const res = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, website }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMessage(data.error ?? 'Something went wrong. Please try again.')
        setState('error')
        return
      }
      setMessage(data.message ?? 'Check your inbox to confirm.')
      setState('sent')
      setEmail('')
    } catch {
      setMessage('Something went wrong. Please try again.')
      setState('error')
    }
  }

  return (
    <form className="space-y-3" onSubmit={submit} noValidate={false}>
      <div>
        <label htmlFor="newsletter-email" className="sr-only">
          Email address
        </label>
        <input
          id="newsletter-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Your email address"
          autoComplete="email"
          data-lpignore="true"
          className="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-400 focus:border-transparent"
        />
      </div>
      {/* Honeypot. Off-screen rather than display:none, which some bots skip. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="newsletter-website">Website</label>
        <input
          id="newsletter-website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
      </div>
      <div>
        <button
          type="submit"
          disabled={state === 'working'}
          className="w-full px-4 py-3 bg-gradient-to-r from-plum-700 to-rose-500 text-white rounded-xl text-sm font-semibold hover:from-plum-800 hover:to-rose-400 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {state === 'working' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
          Subscribe
        </button>
      </div>
      {message && (
        <p role="status" className={`text-xs ${state === 'error' ? 'text-rose-300' : 'text-gray-300'}`}>
          {message}
        </p>
      )}
      <p className="text-[11px] leading-snug text-gray-500">
        We will email you to confirm. Unsubscribe any time. See our{' '}
        <Link href="/privacy" className="underline hover:text-gray-300">
          Privacy Policy
        </Link>
        .
      </p>
    </form>
  )
}
