'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2, MailCheck, ShieldCheck } from 'lucide-react'
import { CODE_LENGTH, RESEND_AFTER_MS } from '@/lib/auth-code'
import { decodeNext } from '@/lib/callback-url'

type Phase =
  | 'checking'
  | 'sending'
  | 'entry'
  | 'working'
  | 'ending'
  | 'stuck'
  | 'undeliverable'
  /** The account is refused outright (403): nothing here can ever succeed, so nothing is offered. */
  | 'refused'

/**
 * Why a code is dead. In LOGIN it is also the marker put on the login URL, so
 * the login form can say why the member is back there.
 */
type EndReason = 'code-expired' | 'code-locked'

/** Where a request with no session at all (so no role to read) is sent. */
const FALLBACK_LOGIN_PATH = '/auth/c/login'

/** Where a LOGIN lands (it resolves the destination from role and host), and the STEP_UP fallback. */
const WELCOME_PATH = '/auth/welcome'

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
 * What to say when a code is dead but the member stays signed in (STEP_UP).
 * The route's own sentences say "sign in again", which would be a lie here.
 */
const STAY_MESSAGES: Record<EndReason, string> = {
  'code-expired': 'That code has expired. Request a new one below.',
  'code-locked': 'Too many attempts on that code. Request a new one below.',
}

/**
 * The two modes of this gate, side by side.
 *
 * LOGIN is the second factor of signing in. STEP_UP is the re-confirmation in
 * front of the safety gates (the crisis lock, re-entry after the panic
 * control) for a member who is ALREADY fully signed in. They share everything
 * else -- the input, the countdown, the resend timing, the error branches --
 * and differ in exactly the six rows below. Every behaviour that differs is
 * read from this table; nothing else in the component asks which mode it is
 * in, so a STEP_UP path cannot quietly take a LOGIN branch.
 *
 * The rows that matter most for safety:
 *   checkDevice  false for STEP_UP: a remembered browser must never satisfy a
 *                step-up, or the gate would be one a stolen laptop passes.
 *   canRemember  false for STEP_UP: it never sends `remember`, so it can never
 *                trust a browser.
 *   onDeadCode   'stay' for STEP_UP: she is signed in and only her step-up
 *                window lapsed, so signing her out mid-crisis would be the harm.
 */
interface GatePolicy {
  /** 1. The purpose posted to BOTH the request and verify routes. */
  purpose: 'LOGIN' | 'STEP_UP'
  /** 2. Whether a remembered browser may satisfy this mode before any code is sent. */
  checkDevice: boolean
  /** 3. Whether the verify body carries `remember` (and so may trust this browser). */
  canRemember: boolean
  /** 4. What an expired or locked-out code does: end the session, or stay and offer another. */
  onDeadCode: 'signout' | 'stay'
  /** 5. Where success goes: the role-resolving welcome page, or straight to `next`. */
  destination: 'welcome' | 'next'
  /** 6. What the page says it is doing. */
  copy: {
    badge: string
    heading: string
    intro: string
    /** What a 403 on the request means to this member; it is permanent, so no retry is offered. */
    refused: string
    /**
     * The way out for someone who is not the account holder (for example, a
     * different person holding the phone). It ends the whole session in BOTH
     * modes, so each mode declares it rather than inheriting it.
     */
    signOutOffer: string
  }
}

const POLICY = {
  login: {
    purpose: 'LOGIN',
    checkDevice: true,
    canRemember: true,
    onDeadCode: 'signout',
    destination: 'welcome',
    copy: {
      badge: 'Step 2 of 2',
      heading: 'Enter your code',
      intro: `Your password checked out. We have sent a ${CODE_LENGTH}-digit code to your email address. If it is not there within a minute, check your spam folder.`,
      refused: 'This account cannot sign in.',
      signOutOffer: 'Not you? Sign out',
    },
  },
  stepUp: {
    purpose: 'STEP_UP',
    checkDevice: false,
    canRemember: false,
    onDeadCode: 'stay',
    destination: 'next',
    copy: {
      badge: 'Confirm it is you',
      heading: 'Confirm it is you to continue where you left off',
      intro: `We have sent a ${CODE_LENGTH}-digit code to your email address. If it is not there within a minute, check your spam folder.`,
      // She is already signed in, so "cannot sign in" would be wrong.
      refused: 'We cannot send a confirmation code for this account, so this step cannot be completed here.',
      // Still offered: if someone else is holding her phone, ending the whole
      // session is the right escape. Worded to say that it is the session
      // that ends, not just this page.
      signOutOffer: 'Not you? Sign out of MyVow',
    },
  },
} as const satisfies Record<string, GatePolicy>

/**
 * The mode named by the query. Strict on purpose: only the exact string
 * 'step-up' selects STEP_UP, and anything else -- absent, wrong case, padded,
 * or hostile -- is LOGIN. The raw value is never passed on as a purpose; the
 * API only ever sees the constant from the selected row.
 */
function policyFor(raw: string | null): GatePolicy {
  return raw === 'step-up' ? POLICY.stepUp : POLICY.login
}

/**
 * The second layer of authentication.
 *
 * In LOGIN mode a password session lands here before it is allowed anywhere
 * near a dashboard. If the member asked us to remember this browser, the device
 * check satisfies the factor and nothing is sent. Otherwise a six-digit code
 * goes to the address the account already proved it controls. In STEP_UP mode
 * (`?purpose=step-up`) a signed-in member re-confirms before a safety gate
 * reopens, and no device is ever consulted.
 *
 * The server -- never this component -- decides whether the factor is
 * satisfied. All this does is collect digits, post them, and refresh the
 * session so middleware can re-read the database.
 *
 * What a failed code does depends on what failed:
 *   - mismatch: they have attempts left, so they stay and try again.
 *   - expired / locked_out: this code is dead and cannot be revived. In LOGIN
 *     the half-authenticated session ends and they return to the login page,
 *     which tells them why; in STEP_UP they are fully signed in, so they stay
 *     and ask for another (see POLICY above).
 *   - no_code / superseded: the gate's own sentence says what to do; they stay.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function CodeGate() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const policy = policyFor(searchParams.get('purpose'))
  const { data: session, update } = useSession()
  // Read at the moment of use, not captured: the session may still be loading
  // when the first render happens.
  const loginPath = useRef(FALLBACK_LOGIN_PATH)
  loginPath.current = loginPathFor((session?.user as { role?: string } | undefined)?.role)

  // The initial phase, like the `started` guard below, is fixed by the policy of
  // the FIRST render. If a search-param-only navigation flips `purpose` on a
  // mounted gate, it re-renders under the other policy without re-running the
  // mount effect. That is safe, not handled: codes are purpose-keyed on the
  // server and only a STEP_UP redemption stamps stepUpVerifiedAt, so a submit
  // under the wrong purpose merely fails. Do not rely on it when changing this.
  const [phase, setPhase] = useState<Phase>(policy.checkDevice ? 'checking' : 'sending')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [canResendAt, setCanResendAt] = useState<number>(0)
  // The current code can no longer be redeemed, but the member stays here (STEP_UP).
  const [codeDead, setCodeDead] = useState(false)

  // Opaque deep-link marker. In LOGIN it is forwarded verbatim and
  // /auth/welcome decodes and re-validates it, so this URL never announces the
  // dashboard it will open.
  const nextToken = searchParams.get('next') || ''
  // The login form's "Remember this device" choice. Only an explicit opt-in
  // remembers: a bounce from middleware carries no such parameter, and a
  // member who unticked the box on a shared machine must not have the browser
  // trusted anyway. Being asked for a code once more costs a minute. (Whether
  // it is sent at all is the policy's call.)
  const remember = searchParams.get('remember') === '1'

  const welcomeUrl = (() => {
    const query = new URLSearchParams()
    if (nextToken) query.set('next', nextToken)
    const qs = query.toString()
    return qs ? `${WELCOME_PATH}?${qs}` : WELCOME_PATH
  })()

  // Where success goes. For STEP_UP that is the page she was trying to reopen,
  // decoded and re-validated here as a same-origin path: a hostile token falls
  // back to the welcome page rather than redirecting anywhere else.
  const successUrl =
    policy.destination === 'next' ? decodeNext(nextToken, WELCOME_PATH) : welcomeUrl

  /**
   * Guards against the mount effect running twice under React strict mode.
   * It also freezes the mode chosen at mount (see the note on `phase` above).
   */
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
      // the destination and middleware read the database, not this call.
    }
    // A route handler, not a page: /api/chatrestore/resume reopens what a safety
    // lock closed and then redirects. A client navigation to it would ask Next
    // for a page payload from something that is not a page, and how that falls
    // back is version-dependent. A member who has just entered the right code
    // must not depend on that, so any API target is a full page load.
    if (successUrl.startsWith('/api/')) {
      window.location.assign(successUrl)
      return
    }
    router.replace(successUrl)
  }, [update, router, successUrl])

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

  /** A code that can no longer be redeemed while the member stays signed in. */
  const retireCode = useCallback((reason: EndReason) => {
    setCodeDead(true)
    // Nothing is left to count down to; "Expires in 0:00" beside a live
    // resend button would read as a bug.
    setSecondsLeft(null)
    setError(STAY_MESSAGES[reason])
    // Nothing is in flight to wait for, so another code is offered at once.
    setCanResendAt(0)
  }, [])

  const requestCode = useCallback(async () => {
    setPhase('sending')
    setError(null)
    setCode('')
    setCodeDead(false)
    try {
      const res = await fetch('/api/auth/code/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: policy.purpose }),
      })
      const data = await res.json().catch(() => ({}))

      if (res.status === 401) {
        // The session lapsed. The role (and so the right portal) is whatever
        // the session last said: in LOGIN the device check has just passed, so
        // it is usually known; only a genuinely role-less session gets the
        // member portal, via loginPathFor's default.
        router.replace(loginPath.current)
        return
      }

      if (res.status === 403) {
        // A permanent refusal: say so in words that fit the mode, and offer
        // nothing to retry.
        setError(policy.copy.refused)
        setPhase('refused')
        return
      }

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
  }, [policy, router])

  // On mount: for LOGIN, a trusted browser first and a code only if that
  // fails. The device check runs once and is never retried: it rotates the
  // trust token with a conditional claim, so a second concurrent check would
  // lose the claim and fall back to a code anyway. STEP_UP never checks the
  // device at all: a remembered browser must not satisfy it.
  useEffect(() => {
    if (started.current) return
    started.current = true

    ;(async () => {
      if (!policy.checkDevice) {
        await requestCode()
        return
      }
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
  }, [policy, router, finish, requestCode])

  // The countdown. On zero, LOGIN ends the half-authenticated session and
  // returns the member to the login page knowing why, rather than bouncing
  // them with no explanation; STEP_UP leaves her signed in and offers another
  // code.
  useEffect(() => {
    if (phase !== 'entry' || expiresAt === null || codeDead) return

    const tick = () => {
      const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left === 0) {
        if (policy.onDeadCode === 'signout') void endSession('code-expired')
        else retireCode('code-expired')
      }
    }

    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [phase, expiresAt, codeDead, policy, endSession, retireCode])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting.current || phase !== 'entry' || codeDead) return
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
        // `remember` is only ever present when the mode may trust a browser.
        body: JSON.stringify({
          purpose: policy.purpose,
          code,
          ...(policy.canRemember ? { remember } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))

      if (res.ok && data.verified === true) {
        await finish()
        return
      }

      // A dead code cannot be revived from this page. In LOGIN the session ends
      // and the login page explains (submitting stays true: nothing more is
      // sent from here). In STEP_UP she stays signed in and asks for another.
      if (data.reason === 'expired' || data.reason === 'locked_out') {
        const reason: EndReason = data.reason === 'expired' ? 'code-expired' : 'code-locked'
        if (policy.onDeadCode === 'signout') return endSession(reason)
        retireCode(reason)
        setCode('')
        submitting.current = false
        setPhase('entry')
        return
      }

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
            <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] font-semibold text-mv-rose-ink mb-3">
              <ShieldCheck className="w-3.5 h-3.5" />
              {policy.copy.badge}
            </span>

            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum mb-3">
              {policy.copy.heading}
            </h1>

            <p className="text-sm text-mv-ink/65 leading-relaxed mb-7">{policy.copy.intro}</p>
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-5"
            >
              {error}
            </p>
          )}

          {phase === 'refused' ? null : phase === 'undeliverable' || phase === 'stuck' ? (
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
                  disabled={busy || codeDead}
                />
              </div>

              <Button
                type="submit"
                disabled={busy || codeDead || code.length !== CODE_LENGTH}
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

              <div className="flex items-center justify-between text-xs text-mv-ink/65">
                <span>
                  {secondsLeft === null
                    ? ''
                    : `Expires in ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`}
                </span>
                <button
                  type="button"
                  onClick={requestCode}
                  disabled={!resendAvailable}
                  className="font-medium text-mv-plum hover:text-mv-rose-ink transition disabled:opacity-40"
                >
                  Send a new code
                </button>
              </div>
            </form>
          )}

          <button
            type="button"
            onClick={() => signOut({ callbackUrl: loginPath.current })}
            className="mt-6 w-full text-center text-xs text-mv-ink/65 hover:text-mv-plum transition"
          >
            {policy.copy.signOutOffer}
          </button>
        </div>

        <p className="text-center text-xs text-mv-mist/70 mt-6 px-6 leading-relaxed">
          MyVow will never ask you for this code. Nobody who calls, emails or messages you needs it.
        </p>
      </div>
    </div>
  )
}
