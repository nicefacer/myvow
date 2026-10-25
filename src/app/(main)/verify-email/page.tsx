'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CheckCircle2, Loader2, Mail, XCircle } from 'lucide-react'

type State = 'idle' | 'verifying' | 'verified' | 'failed'

function VerifyEmailInner() {
  const searchParams = useSearchParams()
  const token = searchParams.get('token')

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
    <div className="min-h-screen flex items-center justify-center mv-gradient-mist p-4">
      <div className="w-full max-w-md rounded-3xl bg-white border border-mv-plum/10 shadow-xl shadow-mv-plum/5 p-8 sm:p-10 text-center">
        {state === 'verifying' && (
          <>
            <Loader2 className="w-12 h-12 text-mv-plum mx-auto mb-6 animate-spin" />
            <h1 className="font-serif text-2xl font-semibold text-mv-plum mb-2">
              Confirming your email…
            </h1>
            <p className="text-sm text-mv-ink/60">This only takes a moment.</p>
          </>
        )}

        {state === 'verified' && (
          <>
            <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-leaf-50 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-mv-leaf" />
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum mb-3">
              Email confirmed
            </h1>
            <p className="text-sm text-mv-ink/65 leading-relaxed mb-8">
              Your address is verified. Sign in and we will email you a six-digit code. It is the second layer that
              protects your account, it expires after five minutes, and MyVow will never ask you for it.
            </p>
            <Button asChild className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]">
              <Link href="/auth/c/login">Sign in</Link>
            </Button>
          </>
        )}

        {(state === 'idle' || state === 'failed') && (
          <>
            <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-mv-mist flex items-center justify-center">
              {state === 'failed' ? (
                <XCircle className="w-8 h-8 text-red-500" />
              ) : (
                <Mail className="w-8 h-8 text-mv-plum" />
              )}
            </div>

            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum mb-3">
              {state === 'failed' ? 'Link expired' : 'Check your email'}
            </h1>

            <p className="text-sm text-mv-ink/65 leading-relaxed mb-7">
              {state === 'failed'
                ? message
                : 'We sent a confirmation link to the address you registered with. Click it to activate your account.'}
            </p>

            {resent ? (
              <p className="text-sm text-mv-leaf bg-leaf-50 border border-leaf-200 rounded-xl px-4 py-3">
                If that address needs verifying, a new link is on its way.
              </p>
            ) : (
              <form onSubmit={handleResend} className="space-y-3 text-left">
                <Label htmlFor="resend-email">Send a new link to</Label>
                <Input
                  id="resend-email"
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                />
                <Button
                  type="submit"
                  disabled={resending}
                  className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
                >
                  {resending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                  Resend confirmation link
                </Button>
              </form>
            )}

            <Link
              href="/auth/c/login"
              className="inline-block mt-6 text-sm font-medium text-mv-plum hover:text-mv-rose transition"
            >
              Back to sign in
            </Link>
          </>
        )}
      </div>
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailInner />
    </Suspense>
  )
}
