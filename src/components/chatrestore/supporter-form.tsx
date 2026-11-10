'use client'

import { useState } from 'react'
import { Loader2, CheckCircle2, AlertCircle } from 'lucide-react'

type Status = 'idle' | 'sending' | 'ok' | 'error'

export function SupporterForm() {
  const [status, setStatus] = useState<Status>('idle')
  const [errorMsg, setErrorMsg] = useState<string>('')

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setStatus('sending')
    setErrorMsg('')
    const fd = new FormData(e.currentTarget)
    const payload = {
      name: String(fd.get('name') || ''),
      email: String(fd.get('email') || ''),
      organization: String(fd.get('organization') || ''),
      role: String(fd.get('role') || ''),
      amount: String(fd.get('amount') || ''),
      message: String(fd.get('message') || ''),
    }
    try {
      const res = await fetch('/api/chatrestore/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'Something went wrong. Please try again.')
        setStatus('error')
        return
      }
      setStatus('ok')
      e.currentTarget.reset()
    } catch (err) {
      setErrorMsg('Network error. Please try again.')
      setStatus('error')
    }
  }

  if (status === 'ok') {
    return (
      <div className="rounded-2xl bg-mv-mist border border-mv-rose/30 p-6 sm:p-8 text-center">
        <CheckCircle2 className="w-10 h-10 text-mv-leaf mx-auto mb-3" />
        <h3 className="font-serif text-xl text-mv-plum mb-2">Thank you.</h3>
        <p className="text-sm text-mv-plum/80">
          Your message reached us. We&apos;ll respond within one business day with the full brief and next steps.
        </p>
      </div>
    )
  }

  const inputCls =
    'w-full rounded-xl border border-mv-plum/15 bg-white/80 px-4 py-3 text-mv-ink placeholder:text-mv-ink/40 focus:border-mv-rose focus:outline-none focus:ring-2 focus:ring-mv-rose/30 transition text-base'

  return (
    <form onSubmit={onSubmit} className="space-y-4" suppressHydrationWarning>
      <div className="grid gap-4 sm:grid-cols-2">
        <div suppressHydrationWarning>
          <label htmlFor="name" className="block text-sm font-medium text-mv-plum mb-1.5">Your name</label>
          <input id="name" name="name" required maxLength={120} className={inputCls} placeholder="Jane Smith" autoComplete="name" suppressHydrationWarning />
        </div>
        <div suppressHydrationWarning>
          <label htmlFor="email" className="block text-sm font-medium text-mv-plum mb-1.5">Email</label>
          <input id="email" name="email" type="email" required className={inputCls} placeholder="you@example.com" autoComplete="email" suppressHydrationWarning />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div suppressHydrationWarning>
          <label htmlFor="organization" className="block text-sm font-medium text-mv-plum mb-1.5">Organization <span className="text-mv-plum/75 font-normal">(optional)</span></label>
          <input id="organization" name="organization" maxLength={160} className={inputCls} placeholder="Grace Church, Anchor Fund…" suppressHydrationWarning />
        </div>
        <div suppressHydrationWarning>
          <label htmlFor="role" className="block text-sm font-medium text-mv-plum mb-1.5">Role <span className="text-mv-plum/75 font-normal">(optional)</span></label>
          <input id="role" name="role" maxLength={160} className={inputCls} placeholder="Pastor, angel supporter, partner…" suppressHydrationWarning />
        </div>
      </div>
      <div>
        <label htmlFor="amount" className="block text-sm font-medium text-mv-plum mb-1.5">Support level you&apos;re considering <span className="text-mv-plum/75 font-normal">(optional)</span></label>
        <select id="amount" name="amount" className={inputCls} defaultValue="">
          <option value="" disabled>Select a range</option>
          <option>Prayer &amp; partnership only</option>
          <option>$5,000 – $25,000</option>
          <option>$25,000 – $75,000</option>
          <option>$75,000 – $150,000</option>
          <option>$150,000 &ndash; $350,000 (lead / full round)</option>
        </select>
      </div>
      <div>
        <label htmlFor="message" className="block text-sm font-medium text-mv-plum mb-1.5">Message</label>
        <textarea id="message" name="message" required maxLength={4000} rows={5} className={inputCls} placeholder="What drew you to ChatRestore? What would you like to know?" />
      </div>

      {status === 'error' && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={status === 'sending'}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-mv-plum text-mv-mist px-6 py-4 text-base font-semibold shadow-lg shadow-mv-plum/20 hover:bg-mv-plum-soft transition disabled:opacity-60 disabled:cursor-not-allowed min-h-[48px]"
      >
        {status === 'sending' ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Sending…
          </>
        ) : (
          <>Request investor follow-up</>
        )}
      </button>
      <p className="text-xs text-mv-plum/75 text-center">
        {process.env.NEXT_PUBLIC_CONTACT_EMAIL ? (
          <>
            Or write directly to{' '}
            <a
              className="underline hover:text-mv-rose-ink"
              href={`mailto:${process.env.NEXT_PUBLIC_CONTACT_EMAIL}`}
            >
              {process.env.NEXT_PUBLIC_CONTACT_EMAIL}
            </a>
          </>
        ) : null}
      </p>
    </form>
  )
}
