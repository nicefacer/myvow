'use client'

import { Suspense, useCallback, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AuthShell } from '@/components/auth/AuthShell'
import { CapCaptcha, resetCap } from '@/components/auth/CapCaptcha'
import { safeNextPath } from '@/lib/safe-next'
import { Loader2, MailCheck } from 'lucide-react'

const BENEFITS = [
  {
    title: 'ChatRestore, any hour',
    body: 'A scripture-anchored companion that answers at 2am without a waiting room.',
  },
  {
    title: 'A private journal',
    body: 'Track what you are carrying week to week, visible only to you.',
  },
  {
    title: 'The community',
    body: 'Walk alongside others in restoration, moderated and safe.',
  },
  {
    title: 'Real coaches when you need one',
    body: 'Escalate from AI to a trained human counsellor in a click.',
  },
]

function RegisterForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  // Set by /r/<code> so the ambassador gets credit for the signup.
  const referralCode = searchParams.get('ref') ?? undefined
  // Where to land after sign-up + sign-in (e.g. a coach booking the visitor
  // started while signed out). Path-only and validated; anything else is null
  // and the normal role-based destination applies.
  const nextPath = safeNextPath(searchParams.get('next'))
  // The sign-in page honours this as a deep link; the role-based landing still
  // has the final say (see landingDestination).
  const signInHref = nextPath
    ? `/auth/c/login?callbackUrl=${encodeURIComponent(nextPath)}`
    : '/auth/c/login'
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
  })
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaUnavailable, setCaptchaUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  const handleCaptcha = useCallback((token: string) => setCaptchaToken(token), [])

  const updateField = (field: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (!captchaToken && !captchaUnavailable) {
      setError('Please complete the captcha below.')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          email: form.email,
          password: form.password,
          captchaToken,
          referralCode,
        }),
      })

      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(data.error ?? 'Registration failed.')
        resetCap()
        setCaptchaToken('')
        setLoading(false)
        return
      }

      // No auto sign-in: the address has to be confirmed first.
      setSentTo(data.email ?? form.email)
    } catch {
      setError('An error occurred. Please try again.')
      setLoading(false)
    }
  }

  if (sentTo) {
    return (
      <div className="w-full max-w-md text-center">
        <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-mv-mist flex items-center justify-center">
          <MailCheck className="w-7 h-7 text-mv-plum" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-serif font-bold text-mv-plum mb-3">
          Confirm your email
        </h1>
        <p className="text-sm text-mv-ink/65 leading-relaxed mb-2">
          We sent a confirmation link to
        </p>
        <p className="font-semibold text-mv-plum mb-6 break-all">{sentTo}</p>
        <p className="text-sm text-mv-ink/60 leading-relaxed mb-8">
          Click the link in that email to activate your account. It expires in 24 hours — check your
          spam folder if it has not arrived within a few minutes.
        </p>
        <Button
          onClick={() => router.push('/verify-email')}
          className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
        >
          I have a confirmation link
        </Button>
        <p className="text-sm text-mv-ink/60 mt-5">
          <Link href={signInHref} className="font-semibold text-mv-plum hover:text-mv-rose transition">
            Back to sign in
          </Link>
        </p>
      </div>
    )
  }

  return (
    <div className="w-full max-w-md space-y-8">
      <div>
        <h1 className="text-3xl font-serif font-bold tracking-tight text-mv-plum">
          Create your account
        </h1>
        <p className="mt-2 text-sm text-mv-ink/60">
          We will email you a link to confirm your address.
        </p>
      </div>

      {error && (
        <div className="p-3 text-sm text-red-700 bg-red-50 rounded-xl border border-red-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label htmlFor="firstName">First name</Label>
            <Input
              id="firstName"
              className="mt-1"
              autoComplete="given-name"
              value={form.firstName}
              onChange={updateField('firstName')}
              required
            />
          </div>
          <div>
            <Label htmlFor="lastName">Last name</Label>
            <Input
              id="lastName"
              className="mt-1"
              autoComplete="family-name"
              value={form.lastName}
              onChange={updateField('lastName')}
              required
            />
          </div>
        </div>

        <div>
          <Label htmlFor="email">Email address</Label>
          <Input
            id="email"
            type="email"
            className="mt-1"
            autoComplete="email"
            value={form.email}
            onChange={updateField('email')}
            required
          />
        </div>

        <div>
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            className="mt-1"
            autoComplete="new-password"
            value={form.password}
            onChange={updateField('password')}
            minLength={8}
            required
          />
          <p className="text-xs text-mv-ink/45 mt-1.5">At least 8 characters.</p>
        </div>

        <div>
          <Label htmlFor="confirmPassword">Confirm password</Label>
          <Input
            id="confirmPassword"
            type="password"
            className="mt-1"
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={updateField('confirmPassword')}
            required
          />
        </div>

        <CapCaptcha
          onChange={handleCaptcha}
          onUnavailable={setCaptchaUnavailable}
          className="flex justify-center"
        />

        <Button
          type="submit"
          className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
          disabled={loading}
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
          Create account
        </Button>

        <p className="text-xs text-mv-ink/45 text-center leading-relaxed">
          By creating an account you agree to our{' '}
          <Link href="/terms" className="underline hover:text-mv-plum">
            Terms &amp; Conditions
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="underline hover:text-mv-plum">
            Privacy Policy
          </Link>
          .
        </p>
      </form>

      <p className="text-sm text-mv-ink/60 text-center">
        Already have an account?{' '}
        <Link href={signInHref} className="font-semibold text-mv-plum hover:text-mv-rose transition">
          Sign in
        </Link>
      </p>
    </div>
  )
}

export default function RegisterPage() {
  return (
    <AuthShell
      portal="Create Account"
      headline="Start where you are. Not where you think you should be."
      benefits={BENEFITS}
      quote={{
        text: 'By wisdom a house is built, and through understanding it is established.',
        source: 'Proverbs 24:3',
      }}
    >
      <Suspense fallback={null}>
        <RegisterForm />
      </Suspense>
    </AuthShell>
  )
}
