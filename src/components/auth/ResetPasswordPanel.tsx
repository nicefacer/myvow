'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CheckCircle2, Loader2, ShieldAlert } from 'lucide-react'
import type { AuthBrand } from '@/lib/auth-brand'
import { brandCopy } from '@/lib/auth-brand-copy'

/**
 * "Choose a new password", shared by both front doors.
 *
 * The token in the URL was minted by /api/auth/forgot-password and is consumed
 * by /api/auth/reset-password -- both shared endpoints, both reached
 * relatively, so this page works identically on either host. What `brand`
 * changes is the skin and where the member is sent once the password is set:
 * ChatRestore's own sign-in rather than the membership's.
 */
export interface ResetPasswordPanelProps {
  brand: AuthBrand
  tone?: 'light' | 'dark'
}

const SKIN = {
  light: {
    card: 'rounded-3xl bg-white border border-mv-plum/10 shadow-xl shadow-mv-plum/5',
    wordmark: 'font-serif text-xl font-bold text-mv-plum',
    heading: 'font-serif text-2xl font-semibold text-mv-plum',
    body: 'text-sm text-mv-ink/65 leading-relaxed',
    hint: 'text-xs text-mv-ink/65',
    field: '',
    label: '',
    icon: 'bg-mv-mist text-mv-plum',
    good: 'bg-leaf-50 text-mv-leaf',
    button: 'bg-mv-plum hover:bg-mv-plum-soft text-white',
    link: 'text-mv-ink/65 hover:text-mv-plum',
    error: 'text-red-700 bg-red-50 border border-red-200',
  },
  dark: {
    card: 'rounded-3xl bg-[#1f1f1f] border border-white/10 shadow-2xl shadow-black/40',
    wordmark: 'text-xl font-semibold text-white',
    heading: 'text-2xl font-semibold text-white',
    body: 'text-sm text-[#b4b4b4] leading-relaxed',
    hint: 'text-xs text-[#8f8f8f]',
    field: 'bg-[#2f2f2f] border-white/10 text-white placeholder:text-[#8f8f8f]',
    label: 'text-[#ececec]',
    icon: 'bg-white/5 text-mv-rose',
    good: 'bg-emerald-500/10 text-emerald-300',
    button: 'bg-white hover:bg-white/90 text-[#171717]',
    link: 'text-[#8f8f8f] hover:text-mv-rose',
    error: 'text-red-300 bg-red-500/10 border border-red-500/20',
  },
} as const

function ResetPasswordInner({ brand, tone = 'light' }: ResetPasswordPanelProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const copy = brandCopy(brand)
  const s = SKIN[tone]

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(data.error ?? 'We could not reset your password.')
        setLoading(false)
        return
      }

      setDone(true)
    } catch {
      setError('Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  if (!token) {
    return (
      <div className={`w-full max-w-md p-8 sm:p-10 text-center ${s.card}`}>
        <div
          className={`w-14 h-14 mx-auto mb-4 rounded-2xl flex items-center justify-center ${s.icon}`}
        >
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h1 className={`${s.heading} mb-2`}>No reset token</h1>
        <p className={`${s.body} mb-7`}>
          This page needs the link from your reset email. Request a new one to continue.
        </p>
        <Button asChild className={`w-full min-h-[48px] ${s.button}`}>
          <Link href="/forgot-password">Request a reset link</Link>
        </Button>
      </div>
    )
  }

  if (done) {
    return (
      <div className={`w-full max-w-md p-8 sm:p-10 text-center ${s.card}`}>
        <div
          className={`w-14 h-14 mx-auto mb-4 rounded-2xl flex items-center justify-center ${s.good}`}
        >
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h1 className={`${s.heading} mb-2`}>Password updated</h1>
        <p className={`${s.body} mb-7`}>
          You can sign in with your new password now. We will still email you a verification code
          as the second layer.
        </p>
        <Button
          onClick={() => router.push(copy.loginPath)}
          className={`w-full min-h-[48px] ${s.button}`}
        >
          Sign in
        </Button>
      </div>
    )
  }

  return (
    <div className={`w-full max-w-md p-8 sm:p-10 ${s.card}`}>
      <div className="text-center">
        <p className={`mb-2 ${s.wordmark}`}>
          {brand === 'CHATRESTORE' ? (
            <>
              Chat<span className={tone === 'dark' ? 'text-mv-rose' : 'text-mv-rose-ink'}>Restore</span>
            </>
          ) : (
            copy.name
          )}
        </p>
        <h1 className={`${s.heading} mb-2`}>Choose a new password</h1>
        <p className={`${s.body} mb-7`}>This link can only be used once.</p>
      </div>

      {error && <div className={`p-3 mb-4 text-sm rounded-xl ${s.error}`}>{error}</div>}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="password" className={s.label}>
            New password
          </Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={s.field}
            required
          />
          <p className={s.hint}>At least 8 characters.</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirm" className={s.label}>
            Confirm new password
          </Label>
          <Input
            id="confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={s.field}
            required
          />
        </div>

        <Button type="submit" className={`w-full min-h-[48px] ${s.button}`} disabled={loading}>
          {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
          Update password
        </Button>
      </form>

      <div className="mt-7 flex justify-center">
        <Link href={copy.loginPath} className={`text-sm transition ${s.link}`}>
          Back to sign in
        </Link>
      </div>
    </div>
  )
}

export function ResetPasswordPanel(props: ResetPasswordPanelProps) {
  return (
    <Suspense fallback={null}>
      <ResetPasswordInner {...props} />
    </Suspense>
  )
}
