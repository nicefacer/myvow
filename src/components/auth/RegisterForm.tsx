'use client'

import { useCallback, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CapCaptcha, resetCap } from '@/components/auth/CapCaptcha'
import { safeNextPath } from '@/lib/safe-next'
import { Loader2, MailCheck } from 'lucide-react'

/**
 * Account creation, shared by every front door that opens one.
 *
 * There are two: /register on the main site, and /signup on
 * chatrestore.<host>, which is where someone who came for the model signs up
 * without being walked through the membership first. They differ in their
 * surrounding copy and in where "Sign in" points -- nothing else -- so the
 * form itself lives here rather than being written twice. A second copy of a
 * captcha-guarded POST is how one of them ends up with the weaker checks.
 *
 * It does not sign anyone in. The address is confirmed by email first, so a
 * successful POST ends on the "confirm your email" panel, not a session.
 */
export interface RegisterFormProps {
  /**
   * The sign-in page for whichever front door this is -- '/auth/c/login' for
   * the member portal, '/login' for ChatRestore. A validated ?next= is carried
   * onto it so someone who already has an account returns where they started.
   */
  signInPath: string
  heading?: string
  subheading?: string
}

export function RegisterForm({
  signInPath,
  heading = 'Create your account',
  subheading = 'We will email you a link to confirm your address.',
}: RegisterFormProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  // Set by /r/<code> so the ambassador gets credit for the signup.
  const referralCode = searchParams.get('ref') ?? undefined
  // Where to land after sign-up + sign-in (e.g. a coach booking the visitor
  // started while signed out). Path-only and validated; anything else is null
  // and the normal role-based destination applies.
  //
  // `callbackUrl` is accepted as well as `next` because middleware names it
  // that when it turns a visitor away from a guarded path. Without it, a
  // bounce from chatrestore.<host>/app/... arrived here with the destination
  // in the query string and this form ignored it.
  const nextPath =
    safeNextPath(searchParams.get('next')) ?? safeNextPath(searchParams.get('callbackUrl'))
  // The sign-in page honours this as a deep link; the role-based landing still
  // has the final say (see landingDestination).
  const signInHref = nextPath
    ? `${signInPath}?callbackUrl=${encodeURIComponent(nextPath)}`
    : signInPath
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
  })
  const [captchaToken, setCaptchaToken] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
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
    if (!acceptedTerms) {
      setError('Please read and accept the Terms & Conditions to continue.')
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
          acceptedTerms,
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
        <p className="text-sm text-mv-ink/65 leading-relaxed mb-8">
          Click the link in that email to activate your account. It expires in 24 hours — check your
          spam folder if it has not arrived within a few minutes.
        </p>
        <Button
          onClick={() => router.push('/verify-email')}
          className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
        >
          I have a confirmation link
        </Button>
        <p className="text-sm text-mv-ink/65 mt-5">
          <Link href={signInHref} className="font-semibold text-mv-plum hover:text-mv-rose-ink transition">
            Back to sign in
          </Link>
        </p>
      </div>
    )
  }

  return (
    <div className="w-full max-w-md space-y-8">
      <div>
        <h1 className="text-3xl font-serif font-bold tracking-tight text-mv-plum">{heading}</h1>
        <p className="mt-2 text-sm text-mv-ink/65">{subheading}</p>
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
          <p className="text-xs text-mv-ink/65 mt-1.5">At least 8 characters.</p>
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

        <label htmlFor="acceptedTerms" className="flex items-start gap-3 text-xs text-mv-ink/70 leading-relaxed">
          <input
            id="acceptedTerms"
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 accent-mv-plum"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            required
          />
          <span>
            I have read and agree to the{' '}
            <Link href="/terms" className="underline hover:text-mv-plum" target="_blank">
              Terms &amp; Conditions
            </Link>{' '}
            and{' '}
            <Link href="/privacy" className="underline hover:text-mv-plum" target="_blank">
              Privacy Policy
            </Link>
            , including that{' '}
            <Link href="/terms#ai-makes-mistakes" className="underline hover:text-mv-plum" target="_blank">
              AI makes mistakes
            </Link>
            .
          </span>
        </label>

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
      </form>

      <p className="text-sm text-mv-ink/65 text-center">
        Already have an account?{' '}
        <Link href={signInHref} className="font-semibold text-mv-plum hover:text-mv-rose-ink transition">
          Sign in
        </Link>
      </p>
    </div>
  )
}
