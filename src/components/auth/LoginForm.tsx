'use client'

import { useCallback, useState, useEffect } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/components/ui/use-toast'
import { Loader2, Fingerprint, Building2 } from 'lucide-react'
import { startAuthentication } from '@simplewebauthn/browser'
import { resolveDestination } from '@/lib/portal-home'
import { encodeNext } from '@/lib/callback-url'
import { CapCaptcha, resetCap } from '@/components/auth/CapCaptcha'

interface LoginFormProps {
  /** Portal label shown above the form. */
  title: string
  /** Where to land once both factors are satisfied. */
  callbackUrl: string
  /** Registration link, when this portal accepts self sign-up. */
  registerHref?: string
  /** Lead-in text before the register link. Defaults to the member wording. */
  registerPrompt?: string
  /** The register link's label. Defaults to "Create one". */
  registerCta?: string
  /**
   * Whether enterprise SSO (Auth0/Entra ID) is configured. Passed from the
   * server page, which can read the Auth0 env; false hides the SSO button
   * entirely rather than offering one that would dead-end.
   */
  ssoEnabled?: boolean
}

export function LoginForm({
  title,
  callbackUrl,
  registerHref,
  registerPrompt,
  registerCta,
  ssoEnabled = false,
}: LoginFormProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaUnavailable, setCaptchaUnavailable] = useState(false)
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()
  const { toast } = useToast()

  // A callbackUrl on the query string (set by middleware) wins over the
  // default, but the host has the final say: a product subdomain serves one
  // dashboard, and any other path would be rewritten into its tree and 404.
  const [hostname, setHostname] = useState('')
  useEffect(() => setHostname(window.location.hostname), [])

  // The page the user originally asked for, if middleware bounced them here from
  // one. It stays readable on THIS login URL (they requested it), but is carried
  // onward to the step-up stages as an opaque token so those URLs never announce
  // the destination.
  const deepLink = searchParams.get('callbackUrl')
  const nextToken = encodeNext(deepLink)
  const stepUpQuery = nextToken ? `?next=${nextToken}` : ''

  // Only used for the SSO hand-off, which redirects through the provider.
  const destination = resolveDestination(hostname, 'MEMBER', deepLink, callbackUrl)

  const handleCaptcha = useCallback((token: string) => setCaptchaToken(token), [])

  /**
   * Password is only the first factor. However this resolves, the user is sent
   * to /auth/passkey, which enrols a passkey on first login and verifies it on
   * every login after that.
   */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!captchaToken && !captchaUnavailable) {
      toast({
        title: 'Please confirm you are human',
        description: 'Complete the captcha below to continue.',
        variant: 'destructive',
      })
      return
    }

    setLoading(true)

    try {
      // Captcha is checked server-side before the credentials are considered.
      const guard = await fetch('/api/auth/captcha-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: captchaToken, action: 'login' }),
      })

      if (!guard.ok) {
        const data = await guard.json().catch(() => ({ error: null }))
        toast({
          title: 'Verification failed',
          description: data.error ?? 'Please complete the captcha again.',
          variant: 'destructive',
        })
        resetCap()
        setCaptchaToken('')
        setLoading(false)
        return
      }

      const res = await signIn('credentials', { redirect: false, email, password })

      if (res?.error) {
        toast({
          title: 'Login failed',
          description: 'That email and password combination was not recognised.',
          variant: 'destructive',
        })
        resetCap()
        setCaptchaToken('')
        setLoading(false)
        return
      }

      // Hand off to the passkey gate — it decides enrol vs. verify. The
      // destination is resolved from role + host at /auth/welcome; only an
      // opaque deep-link token rides along, never the readable path.
      router.push(`/auth/passkey${stepUpQuery}`)
    } catch {
      toast({
        title: 'Error',
        description: 'Something went wrong. Please try again.',
        variant: 'destructive',
      })
      setLoading(false)
    }
  }

  /** Passkey-only sign-in: satisfies both factors in one ceremony. */
  const handlePasskeyLogin = async () => {
    if (!email) {
      toast({
        title: 'Email required',
        description: 'Enter your email first so we know which passkey to ask for.',
        variant: 'destructive',
      })
      return
    }

    setLoading(true)
    try {
      const res = await fetch(
        `/api/auth/passkey/generate-auth-options?email=${encodeURIComponent(email)}`
      )
      const options = await res.json()
      if (options.error) throw new Error('No passkey is registered for that email.')

      let authResp
      try {
        authResp = await startAuthentication({ optionsJSON: options })
      } catch (error: any) {
        if (error?.name === 'NotAllowedError') throw new Error('Authentication cancelled.')
        throw error
      }

      const signInRes = await signIn('passkey', {
        redirect: false,
        email,
        response: JSON.stringify(authResp),
      })

      if (signInRes?.error) throw new Error('Passkey login failed.')

      router.push(`/auth/welcome${stepUpQuery}`)
    } catch (err: any) {
      toast({
        title: 'Login failed',
        description: err?.message ?? 'Passkey authentication failed.',
        variant: 'destructive',
      })
      setLoading(false)
    }
  }

  return (
    <div className="w-full max-w-md space-y-8">
      <div>
        <h1 className="text-3xl font-serif font-bold tracking-tight text-mv-plum">{title}</h1>
        <p className="mt-2 text-sm text-mv-ink/60">
          Sign in with your password, then confirm with your passkey.
        </p>
      </div>

      <form className="space-y-6" onSubmit={handleSubmit}>
        <div className="space-y-4">
          <div>
            <Label htmlFor="email">Email address</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="mt-1"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="mt-1"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        </div>

        <div className="flex items-center justify-between">
          <label htmlFor="remember-me" className="flex items-center gap-2 text-sm text-mv-ink/70">
            <input
              id="remember-me"
              name="remember-me"
              type="checkbox"
              className="h-4 w-4 rounded border-mv-plum/30 text-mv-plum focus:ring-mv-rose"
            />
            Remember me
          </label>

          <Link
            href="/forgot-password"
            className="text-sm font-medium text-mv-plum hover:text-mv-rose transition"
          >
            Forgot your password?
          </Link>
        </div>

        <CapCaptcha
          onChange={handleCaptcha}
          onUnavailable={setCaptchaUnavailable}
          className="flex justify-center"
        />

        <div className="space-y-3">
          <Button
            type="submit"
            className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
            disabled={loading}
          >
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : 'Sign in'}
          </Button>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-mv-plum/15" />
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="bg-white px-2 text-mv-ink/40">or</span>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full border-mv-plum/20 text-mv-plum hover:bg-mv-mist min-h-[48px]"
            onClick={handlePasskeyLogin}
            disabled={loading}
          >
            <Fingerprint className="mr-2 h-4 w-4" /> Sign in with passkey
          </Button>

          {ssoEnabled && (
            <Button
              type="button"
              variant="outline"
              className="w-full border-mv-plum/20 text-mv-plum hover:bg-mv-mist min-h-[48px]"
              onClick={() => signIn('auth0', { callbackUrl: destination })}
              disabled={loading}
            >
              <Building2 className="mr-2 h-4 w-4" /> Sign in with your organisation (SSO)
            </Button>
          )}
        </div>
      </form>

      {registerHref && (
        <p className="text-sm text-mv-ink/60 text-center">
          {registerPrompt ?? 'Don’t have an account?'}{' '}
          <Link
            href={registerHref}
            className="font-semibold text-mv-plum hover:text-mv-rose transition"
          >
            {registerCta ?? 'Create one'}
          </Link>
        </p>
      )}
    </div>
  )
}
