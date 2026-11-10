'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CheckCircle2, Loader2, Mail, XCircle } from 'lucide-react'
import type { AuthBrand } from '@/lib/auth-brand'
import { brandCopy } from '@/lib/auth-brand-copy'

/**
 * Email confirmation, shared by both products' front doors.
 *
 * There are two pages: /verify-email on the main site and /verify-email on
 * chatrestore.<host>, which is served from ChatRestore's own tree so it carries
 * ChatRestore's chrome instead of MyVow's header and footer. They differ in
 * their skin and in where "Sign in" points -- nothing else -- so the token
 * handling lives here rather than being written twice. Two copies of a flow
 * that consumes a one-shot token is how one of them ends up treating a failure
 * as a success.
 *
 * `brand` is resolved on the SERVER from the Host header and passed in by the
 * page (see src/lib/auth-brand-copy.ts for why it is not read from
 * window.location here). It decides the sign-in destination, which is the bug
 * this fixes: the button was hardcoded to /auth/c/login, so confirming a
 * ChatRestore address handed you to the MyVow membership login.
 */
export interface VerifyEmailPanelProps {
  brand: AuthBrand
  /** ChatRestore's workspace chrome is dark; the main site's is not. */
  tone?: 'light' | 'dark'
}

type State = 'idle' | 'verifying' | 'verified' | 'failed'

/** One class set per skin, so a branch is never written twice inline. */
const SKIN = {
  light: {
    card: 'rounded-3xl bg-white border border-mv-plum/10 shadow-xl shadow-mv-plum/5',
    heading: 'font-serif text-2xl sm:text-3xl font-semibold text-mv-plum',
    body: 'text-sm text-mv-ink/65 leading-relaxed',
    icon: 'bg-mv-mist text-mv-plum',
    good: 'bg-leaf-50 text-mv-leaf',
    button: 'bg-mv-plum hover:bg-mv-plum-soft text-white',
    link: 'text-mv-plum hover:text-mv-rose-ink',
    note: 'text-mv-leaf bg-leaf-50 border border-leaf-200',
    spinner: 'text-mv-plum',
  },
  dark: {
    card: 'rounded-3xl bg-[#1f1f1f] border border-white/10 shadow-2xl shadow-black/40',
    heading: 'text-2xl sm:text-3xl font-semibold text-white',
    body: 'text-sm text-[#b4b4b4] leading-relaxed',
    icon: 'bg-white/5 text-mv-rose',
    good: 'bg-emerald-500/10 text-emerald-300',
    button: 'bg-white hover:bg-white/90 text-[#171717]',
    link: 'text-mv-rose hover:text-white',
    note: 'text-emerald-300 bg-emerald-500/10 border border-emerald-500/20',
    spinner: 'text-mv-rose',
  },
} as const

function VerifyEmailInner({ brand, tone = 'light' }: VerifyEmailPanelProps) {
  const searchParams = useSearchParams()
  const token = searchParams.get('token')
  const copy = brandCopy(brand)
  const s = SKIN[tone]

  const [state, setState] = useState<State>(token ? 'verifying' : 'idle')
  const [message, setMessage] = useState('')
  const [resendEmail, setResendEmail] = useState('')
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)

  useEffect(() => {
    if (!token) return

    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        })
        const data = await res.json().catch(() => ({}))
        if (cancelled) return

        if (res.ok && data.verified) {
          setState('verified')
        } else {
          setState('failed')
          setMessage(data.error ?? 'That confirmation link is not valid.')
        }
      } catch {
        if (!cancelled) {
          setState('failed')
          setMessage('We could not reach the server. Please try again.')
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [token])

  // The resend is a relative POST, so it carries this host -- which is how the
  // new link comes back to the product the member is actually looking at.
  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault()
    setResending(true)
    try {
      await fetch('/api/auth/verify-email', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resendEmail }),
      })
      setResent(true)
    } finally {
      setResending(false)
    }
  }

  return (
    <div className={`w-full max-w-md p-8 sm:p-10 text-center ${s.card}`}>
      {state === 'verifying' && (
        <>
          <Loader2 className={`w-12 h-12 mx-auto mb-6 animate-spin ${s.spinner}`} />
          <h1 className={`${s.heading} mb-2`}>Confirming your email...</h1>
          <p className={s.body}>This only takes a moment.</p>
        </>
      )}

      {state === 'verified' && (
        <>
          <div
            className={`w-16 h-16 mx-auto mb-6 rounded-2xl flex items-center justify-center ${s.good}`}
          >
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h1 className={`${s.heading} mb-3`}>Email confirmed</h1>
          <p className={`${s.body} mb-8`}>{copy.confirmed}</p>
          <Button asChild className={`w-full min-h-[48px] ${s.button}`}>
            <Link href={copy.loginPath}>Sign in</Link>
          </Button>
        </>
      )}

      {(state === 'idle' || state === 'failed') && (
        <>
          <div
            className={`w-16 h-16 mx-auto mb-6 rounded-2xl flex items-center justify-center ${s.icon}`}
          >
            {state === 'failed' ? (
              <XCircle className="w-8 h-8 text-red-400" />
            ) : (
              <Mail className="w-8 h-8" />
            )}
          </div>

          <h1 className={`${s.heading} mb-3`}>
            {state === 'failed' ? 'Link expired' : 'Check your email'}
          </h1>

          <p className={`${s.body} mb-7`}>
            {state === 'failed'
              ? message
              : 'We sent a confirmation link to the address you registered with. Click it to activate your account.'}
          </p>

          {resent ? (
            <p className={`text-sm rounded-xl px-4 py-3 ${s.note}`}>
              If that address needs verifying, a new link is on its way.
            </p>
          ) : (
            <form onSubmit={handleResend} className="space-y-3 text-left">
              <Label htmlFor="resend-email" className={tone === 'dark' ? 'text-[#ececec]' : ''}>
                Send a new link to
              </Label>
              <Input
                id="resend-email"
                type="email"
                required
                placeholder="you@example.com"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                className={
                  tone === 'dark'
                    ? 'bg-[#2f2f2f] border-white/10 text-white placeholder:text-[#8f8f8f]'
                    : ''
                }
              />
              <Button
                type="submit"
                disabled={resending}
                className={`w-full min-h-[48px] ${s.button}`}
              >
                {resending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                Resend confirmation link
              </Button>
            </form>
          )}

          <Link
            href={copy.loginPath}
            className={`inline-block mt-6 text-sm font-medium transition ${s.link}`}
          >
            Back to sign in
          </Link>
        </>
      )}
    </div>
  )
}

export function VerifyEmailPanel(props: VerifyEmailPanelProps) {
  return (
    <Suspense fallback={null}>
      <VerifyEmailInner {...props} />
    </Suspense>
  )
}
