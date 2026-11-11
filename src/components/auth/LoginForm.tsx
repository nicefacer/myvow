'use client'

import { useCallback, useState, useEffect } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/components/ui/use-toast'
import { Loader2, Building2 } from 'lucide-react'
import { useCookieChoice } from '@/components/legal/useCookieChoice'
import { resolveDestination } from '@/lib/portal-home'
import { encodeNext } from '@/lib/callback-url'
import { CapCaptcha, resetCap } from '@/components/auth/CapCaptcha'
import { SERVICE_UNAVAILABLE } from '@/lib/auth-errors'

/** What to tell a member the code page returned here, keyed by its `reason` marker. */
// A Map, not an object literal: the marker is attacker-controlled text, and a
// plain object would answer `constructor` with a function React cannot render.
const SIGNED_OUT_NOTICES = new Map<string, string>([
  [
    'code-expired',
    'Your code expired, so you have not been signed in yet. Please sign in again and we will send you a new one.',
  ],
  [
    'code-locked',
    'There were too many attempts on that code, so you have not been signed in yet. Please sign in again and we will send you a new one.',
  ],
])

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
  /**
   * How many days a remembered browser stays trusted, as configured on the
   * server (AUTH_TRUSTED_DEVICE_DAYS). Passed from the server page for the same
   * reason as ssoEnabled: the window is server-side policy, so the label is
   * derived from it and cannot disagree with it. 0 means device trust is off,
   * and the checkbox is not offered at all rather than offered and inert. The
   * default is 0, so a page that forgets to pass it offers nothing it cannot
   * promise.
   */
  trustDays?: number
}

/**
 * Whether to offer the "remember this device" box.
 *
 * Two gates, and both have to pass. `trustDays > 0` is server policy
 * (AUTH_TRUSTED_DEVICE_DAYS); the cookie choice is the viewer's, recorded by
 * the cookie dialog. An undecided viewer counts as a decline -- they are being
 * asked right now, and offering the box while the dialog is still up would
 * make the dialog decorative.
 *
 * `ready` keeps it off until the client has read localStorage, which the
 * server cannot see. The box therefore appears a beat after hydration rather
 * than being rendered on the server and then withdrawn.
 */
function useOfferRememberDevice(trustDays: number): boolean {
  const { choice, ready } = useCookieChoice()
  return trustDays > 0 && ready && choice === 'accepted'
}

export function LoginForm({
  title,
  callbackUrl,
  registerHref,
  registerPrompt,
  registerCta,
  ssoEnabled = false,
  trustDays = 0,
}: LoginFormProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaUnavailable, setCaptchaUnavailable] = useState(false)
  const [loading, setLoading] = useState(false)
  // Whether to remember this browser, so the next login can skip the emailed code.
  // Opt-in: a first sign-in on a shared or library machine must not trust that
  // browser unless the member chose it.
  const [remember, setRemember] = useState(false)
  // Server policy AND the viewer's cookie choice. See useOfferRememberDevice.
  const offerRemember = useOfferRememberDevice(trustDays)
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

  // Set by the code page when it ended the session, so a member who is back
  // here learns why rather than wondering what they did wrong.
  const signedOutNotice = SIGNED_OUT_NOTICES.get(searchParams.get('reason') ?? '') ?? null

  // Only used for the SSO hand-off, which redirects through the provider.
  const destination = resolveDestination(hostname, 'MEMBER', deepLink, callbackUrl)

  const handleCaptcha = useCallback((token: string) => setCaptchaToken(token), [])

  /**
   * Password is only the first factor. However this resolves, the user is sent
   * to /auth/verify, which checks whether this browser is remembered and asks
   * for a code when it is not.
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
        // Not every failure is a wrong password. authorize() throws
        // SERVICE_UNAVAILABLE when something on our side broke -- an
        // unreachable database, a sealed identity that would not open -- and
        // telling that member their details were not recognised is simply
        // untrue. It also sent at least one outage to be debugged as an auth
        // bug, because the only thing the app said pointed at the credentials.
        //
        // Anything else keeps the unchanged wording, which deliberately does
        // not say WHICH part was wrong: an unknown address, a deactivated
        // account and a bad password must stay indistinguishable here.
        const serviceUnavailable = res.error === SERVICE_UNAVAILABLE
        toast({
          title: serviceUnavailable ? 'We could not sign you in' : 'Login failed',
          description: serviceUnavailable
            ? 'Something went wrong on our side, so this is not about your details. Please try again in a moment.'
            : 'That email and password combination was not recognised.',
          variant: 'destructive',
        })
        resetCap()
        setCaptchaToken('')
        setLoading(false)
        return
      }

      // Hand off to the verification gate -- it decides remembered device vs.
      // code. The destination is resolved from role + host at /auth/welcome;
      // only an opaque deep-link token rides along, never the readable path.
      const handoff = new URLSearchParams()
      if (nextToken) handoff.set('next', nextToken)
      handoff.set('remember', offerRemember && remember ? '1' : '0')
      router.push(`/auth/verify?${handoff.toString()}`)
    } catch {
      toast({
        title: 'Error',
        description: 'Something went wrong. Please try again.',
        variant: 'destructive',
      })
      setLoading(false)
    }
  }

  return (
    <div className="w-full max-w-md space-y-8">
      <div>
        <h1 className="text-3xl font-serif font-bold tracking-tight text-mv-plum">{title}</h1>
        <p className="mt-2 text-sm text-mv-ink/65">
          Sign in with your password, then confirm with the code we send you.
        </p>
      </div>

      {signedOutNotice && (
        <p
          role="status"
          className="text-sm text-mv-ink/80 bg-mv-mist border border-mv-plum/15 rounded-xl px-4 py-3"
        >
          {signedOutNotice}
        </p>
      )}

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
          {offerRemember ? (
            <label htmlFor="remember-me" className="flex items-center gap-2 text-sm text-mv-ink/70">
              <input
                id="remember-me"
                name="remember-me"
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-4 w-4 rounded border-mv-plum/30 text-mv-plum focus:ring-mv-rose"
              />
              {`Remember this device for ${trustDays} ${trustDays === 1 ? 'day' : 'days'}`}
            </label>
          ) : (
            <span />
          )}

          <Link
            href="/forgot-password"
            className="text-sm font-medium text-mv-plum hover:text-mv-rose-ink transition"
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

          {ssoEnabled && (
            <>
              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-mv-plum/15" />
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="bg-white px-2 text-mv-ink/65">or</span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full border-mv-plum/20 text-mv-plum hover:bg-mv-mist min-h-[48px]"
                onClick={() => signIn('auth0', { callbackUrl: destination })}
                disabled={loading}
              >
                <Building2 className="mr-2 h-4 w-4" /> Sign in with your organisation (SSO)
              </Button>
            </>
          )}
        </div>
      </form>

      {registerHref && (
        <p className="text-sm text-mv-ink/65 text-center">
          {registerPrompt ?? 'Don\u2019t have an account?'}{' '}
          <Link
            href={registerHref}
            className="font-semibold text-mv-plum hover:text-mv-rose-ink transition"
          >
            {registerCta ?? 'Create one'}
          </Link>
        </p>
      )}
    </div>
  )
}
