'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2, MailCheck, ShieldCheck } from 'lucide-react'
import { CODE_LENGTH, RESEND_AFTER_MS } from '@/lib/auth-code'

type Phase =
  | 'checking'
  | 'sending'
  | 'entry'
  | 'working'
  | 'ending'
  | 'stuck'
  | 'undeliverable'

/**
 * Why a member is being returned to the login page. The login form reads the
 * marker and says so, so nobody is bounced with no explanation.
 */
type EndReason = 'code-expired' | 'code-locked'

/** Where a request with no session at all (so no role to read) is sent. */
const FALLBACK_LOGIN_PATH = '/auth/c/login'

/**
 * The login page of the portal this member signs in through.
 *
 * Mirrors the PORTALS table in middleware, and reads the role from the
 * half-authenticated session -- the one source that is right on a direct
 * sign-in as well as on a bounce from a deep link, and that nothing in the URL
 * can influence. Anything unrecognised gets the member portal.
 */
function loginPathFor(role: unknown): string {
  switch (role) {
    case 'COACH':
      return '/auth/o/login'
    case 'ADMIN':
    case 'SUPER_ADMIN':
      return '/auth/d/login'
    case 'STAFF':
      return '/auth/s/login'
    case 'VOLUNTEER':
      return '/auth/a/login'
    default:
      return FALLBACK_LOGIN_PATH
  }
}

/**
 * What to say when the code is gone or has been replaced. The route's own
 * sentences say "sign in again", but this page does not sign anyone out for
 * these two, so they are pointed at the button that is actually here.
 */
const NO_CODE_MESSAGE = 'There is no code waiting. Request a new one below.'
const SUPERSEDED_MESSAGE =
  'That code was replaced by a newer one. Enter the most recent code we sent, or request a new one below.'

/**
 * The second layer of authentication.
 *
 * A password session lands here before it is allowed anywhere near a
 * dashboard. If the member asked us to remember this browser, the device check
 * satisfies the factor and nothing is sent. Otherwise a six-digit code goes to
 * the address the account already proved it controls.
 *
 * The server -- never this component -- decides whether the factor is
 * satisfied. All this does is collect digits, post them, and refresh the
 * session so middleware can re-read the database.
 *
 * What a failed code does depends on what failed:
 *   - mismatch: they have attempts left, so they stay and try again.
 *   - expired / locked_out: this code is dead and cannot be revived, so the
 *     half-authenticated session ends and they return to the login page, which
 *     tells them why.
 *   - no_code / superseded: the route's sentence says what to do; they stay.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function CodeGate() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { data: session, update } = useSession()
  // Read at the moment of use, not captured: the session may still be loading
  // when the first render happens.
  const loginPath = useRef(FALLBACK_LOGIN_PATH)
  loginPath.current = loginPathFor((session?.user as { role?: string } | undefined)?.role)

  const [phase, setPhase] = useState<Phase>('checking')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [canResendAt, setCanResendAt] = useState<number>(0)

  // Opaque deep-link marker, forwarded verbatim. /auth/welcome decodes and
  // re-validates it, so this URL never announces the dashboard it will open.
  const nextToken = searchParams.get('next') || ''
  // The login form's "Remember this device" choice. Only an explicit opt-in
  // remembers: a bounce from middleware carries no such parameter, and a
  // member who unticked the box on a shared machine must not have the browser
  // trusted anyway. Being asked for a code once more costs a minute.
  const remember = searchParams.get('remember') === '1'

  const welcomeUrl = (() => {
    const query = new URLSearchParams()
    if (nextToken) query.set('next', nextToken)
    const qs = query.toString()
    return qs ? `/auth/welcome?${qs}` : '/auth/welcome'
  })()

  /** Guards against the mount effect running twice under React strict mode. */
  const started = useRef(false)
  /**
   * True from the moment a verification is sent until it comes back wrong.
   * Read synchronously, so a second submit in the same tick (Enter twice, or a
   * double click that beat the re-render) is ignored rather than raced. It is
   * never cleared on success, so nothing can paint an error over a login that
   * is already navigating.
   */
  const submitting = useRef(false)
  /** True once the session is being ended, so it is only ever ended once. */
  const ending = useRef(false)

  const finish = useCallback(async () => {
    try {
      await update()
    } catch {
      // The code is already spent, so there is nothing to retry here. Move on:
      // the welcome page and middleware read the database, not this call.
    }
    router.replace(welcomeUrl)
  }, [update, router, welcomeUrl])

  /** What the session is being ended for, so a failed attempt can be retried. */
  const endReason = useRef<EndReason>('code-expired')

  const endSession = useCallback(async (reason: EndReason) => {
    if (ending.current) return
    ending.current = true
    endReason.current = reason
    setPhase('ending')
    try {
      await signOut({ callbackUrl: `${loginPath.current}?reason=${reason}` })
    } catch {
      // A flaky network must not leave the member looking at a disabled form
      // with no way out.
      ending.current = false
      setError('We could not sign you out just now. Please check your connection and try again.')
      setPhase('stuck')
    }
  }, [])

  const requestCode = useCallback(async () => {
    setPhase('sending')
    setError(null)
    setCode('')
    try {
      const res = await fetch('/api/auth/code/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: 'LOGIN' }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(data.error ?? 'We could not send your code just now. Please try again in a moment.')
        setPhase('undeliverable')
        return
      }

      setExpiresAt(new Date(data.expiresAt).getTime())
      setCanResendAt(Date.now() + RESEND_AFTER_MS)
      setPhase('entry')
    } catch {
      setError('We could not reach the server. Please refresh and try again.')
      setPhase('undeliverable')
    }
  }, [])

  // On mount: trusted browser first, a code only if that fails. The device
  // check runs once and is never retried: it rotates the trust token with a
  // conditional claim, so a second concurrent check would lose the claim and
  // fall back to a code anyway.
  useEffect(() => {
    if (started.current) return
    started.current = true

    ;(async () => {
      try {
        const res = await fetch('/api/auth/device/check', { method: 'POST' })
        if (res.status === 401) {
          // No session, so there is no role to read: the member portal.
          router.replace(FALLBACK_LOGIN_PATH)
          return
        }
        const data = await res.json().catch(() => ({ trusted: false }))
        if (data.trusted) {
          await finish()
          return
        }
      } catch {
        // Fall through to the code: an unreachable device check must not
        // strand a member who can still receive a code.
      }
      await requestCode()
    })()
  }, [router, finish, requestCode])

  // The countdown. On zero the half-authenticated session is ended and the
  // member is returned to the login page knowing why, rather than being
  // bounced with no explanation.
  useEffect(() => {
    if (phase !== 'entry' || expiresAt === null) return

    const tick = () => {
      const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left === 0) void endSession('code-expired')
    }

    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [phase, expiresAt, endSession])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting.current || phase !== 'entry') return
    if (code.length !== CODE_LENGTH) {
      setError(`Please enter all ${CODE_LENGTH} digits.`)
      return
    }

    submitting.current = true
    setPhase('working')
    setError(null)
    try {
      const res = await fetch('/api/auth/code/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: 'LOGIN', code, remember }),
      })
      const data = await res.json().catch(() => ({}))

      if (res.ok && data.verified === true) {
        await finish()
        return
      }

      // A dead code cannot be revived from this page, so end the session and
      // let the login page explain. submitting stays true: nothing more is
      // sent from here.
      if (data.reason === 'expired') return endSession('code-expired')
      if (data.reason === 'locked_out') return endSession('code-locked')

      // Anything else is not a dead end. For a missing or replaced code there
      // is nothing in flight to wait for, so a new one is offered at once
      // (the route's own limiter still protects the endpoint) and the route's
      // "sign in again" is swapped for words that match the button here.
      if (data.reason === 'no_code' || data.reason === 'superseded') {
        setError(data.reason === 'no_code' ? NO_CODE_MESSAGE : SUPERSEDED_MESSAGE)
        setCanResendAt(0)
      } else {
        setError(data.error ?? 'That code did not work. Please try again.')
      }
      setCode('')
      submitting.current = false
      setPhase('entry')
    } catch {
      setError('We could not reach the server. Please try again.')
      submitting.current = false
      setPhase('entry')
    }
  }

  const busy =
    phase === 'checking' || phase === 'sending' || phase === 'working' || phase === 'ending'
  const resendAvailable = phase === 'entry' && Date.now() >= canResendAt

  return (
    <div className="min-h-screen mv-gradient-hero flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="rounded-3xl bg-white shadow-2xl shadow-black/20 p-8 sm:p-10">
          <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-mv-mist flex items-center justify-center">
            <MailCheck className="w-7 h-7 text-mv-plum" />
          </div>

          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] font-semibold text-mv-rose mb-3">
              <ShieldCheck className="w-3.5 h-3.5" />
              Step 2 of 2
            </span>

            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum mb-3">
              Enter your code
            </h1>

            <p className="text-sm text-mv-ink/65 leading-relaxed mb-7">
              Your password checked out. We have sent a {CODE_LENGTH}-digit code to your email
              address. If it is not there within a minute, check your spam folder.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-5"
            >
              {error}
            </p>
          )}

          {phase === 'undeliverable' || phase === 'stuck' ? (
            <Button
              onClick={phase === 'stuck' ? () => void endSession(endReason.current) : requestCode}
              className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
            >
              Try again
            </Button>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <div>
                <Label htmlFor="code">Verification code</Label>
                <Input
                  id="code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={CODE_LENGTH}
                  // Digits only, so a pasted "123 456" arrives clean rather
                  // than being refused for its punctuation.
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, CODE_LENGTH))
                  }
                  className="mt-1 text-center text-2xl tracking-[0.5em] font-semibold"
                  disabled={busy}
                />
              </div>

              <Button
                type="submit"
                disabled={busy || code.length !== CODE_LENGTH}
                className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
              >
                {busy ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {phase === 'checking'
                      ? 'Checking this device...'
                      : phase === 'sending'
                        ? 'Sending your code...'
                        : phase === 'ending'
                          ? 'Returning to sign in...'
                          : 'Confirming...'}
                  </>
                ) : (
                  'Confirm and continue'
                )}
              </Button>

              <div className="flex items-center justify-between text-xs text-mv-ink/50">
                <span>
                  {secondsLeft === null
                    ? ''
                    : `Expires in ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`}
                </span>
                <button
                  type="button"
                  onClick={requestCode}
                  disabled={!resendAvailable}
                  className="font-medium text-mv-plum hover:text-mv-rose transition disabled:opacity-40"
                >
                  Send a new code
                </button>
              </div>
            </form>
          )}

          <button
            type="button"
            onClick={() => signOut({ callbackUrl: loginPath.current })}
            className="mt-6 w-full text-center text-xs text-mv-ink/45 hover:text-mv-plum transition"
          >
            Not you? Sign out
          </button>
        </div>

        <p className="text-center text-xs text-mv-mist/50 mt-6 px-6 leading-relaxed">
          MyVow will never ask you for this code. Nobody who calls, emails or messages you needs it.
        </p>
      </div>
    </div>
  )
}
