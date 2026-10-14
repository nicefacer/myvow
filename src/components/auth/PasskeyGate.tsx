'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/use-toast'
import { Fingerprint, Loader2, ShieldCheck, KeyRound } from 'lucide-react'

type Mode = 'checking' | 'enrol' | 'verify' | 'working'

/**
 * The second layer of authentication.
 *
 * A password session lands here before it is allowed anywhere near a
 * dashboard. First-time users enrol a passkey; returning users verify the one
 * they already have. Either way the server — not this component — decides
 * whether the factor is satisfied, then the session is refreshed to pick up
 * the upgraded token.
 */
export function PasskeyGate() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { update } = useSession()
  const { toast } = useToast()

  const [mode, setMode] = useState<Mode>('checking')
  const [error, setError] = useState<string | null>(null)

  // Opaque deep-link marker, forwarded verbatim. It is already an encoded
  // token; /auth/welcome decodes and re-validates it. Never the readable path.
  const nextToken = searchParams.get('next') || ''
  const welcomeUrl = `/auth/welcome${nextToken ? `?next=${nextToken}` : ''}`

  // Decide enrol vs. verify from the account's actual passkey count.
  useEffect(() => {
    let cancelled = false

    ;(async () => {
      try {
        const res = await fetch('/api/auth/me')
        if (!res.ok) {
          router.replace('/auth/c/login')
          return
        }
        const data = await res.json()
        if (cancelled) return

        if (data.user?.passkeyVerified) {
          router.replace(welcomeUrl)
          return
        }

        setMode(data.user?.hasPasskey ? 'verify' : 'enrol')
      } catch {
        if (!cancelled) setError('We could not reach the server. Please refresh and try again.')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [router, welcomeUrl])

  /** Finish: refresh the JWT so middleware sees the satisfied factor. */
  const completeAndContinue = useCallback(async () => {
    await update()
    router.replace(welcomeUrl)
  }, [update, router, welcomeUrl])

  const handleEnrol = async () => {
    setMode('working')
    setError(null)
    try {
      const optionsRes = await fetch('/api/auth/passkey/generate-options')
      const options = await optionsRes.json()
      if (options.error) throw new Error(options.error)

      let attResp
      try {
        attResp = await startRegistration({ optionsJSON: options })
      } catch (err: any) {
        if (err?.name === 'NotAllowedError') throw new Error('Passkey setup was cancelled.')
        throw err
      }

      const verifyRes = await fetch('/api/auth/passkey/verify-registration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(attResp),
      })
      const verification = await verifyRes.json()
      if (!verification.verified) throw new Error('We could not register that passkey.')

      toast({ title: 'Passkey created', description: 'This device can now confirm it is you.' })
      await completeAndContinue()
    } catch (err: any) {
      setError(err?.message ?? 'Passkey setup failed.')
      setMode('enrol')
    }
  }

  const handleVerify = async () => {
    setMode('working')
    setError(null)
    try {
      const optionsRes = await fetch('/api/auth/passkey/step-up/generate-options')
      if (optionsRes.status === 409) {
        // Passkey was removed since sign-in — fall back to enrolment.
        setMode('enrol')
        return
      }
      const options = await optionsRes.json()
      if (options.error) throw new Error(options.error)

      let authResp
      try {
        authResp = await startAuthentication({ optionsJSON: options })
      } catch (err: any) {
        if (err?.name === 'NotAllowedError') throw new Error('Passkey confirmation was cancelled.')
        throw err
      }

      const verifyRes = await fetch('/api/auth/passkey/step-up/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authResp),
      })
      const verification = await verifyRes.json()
      if (!verification.verified) throw new Error(verification.error ?? 'Passkey confirmation failed.')

      await completeAndContinue()
    } catch (err: any) {
      setError(err?.message ?? 'Passkey confirmation failed.')
      setMode('verify')
    }
  }

  const enrolling = mode === 'enrol'
  const busy = mode === 'working' || mode === 'checking'

  return (
    <div className="min-h-screen mv-gradient-hero flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="rounded-3xl bg-white shadow-2xl shadow-black/20 p-8 sm:p-10 text-center">
          <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-mv-mist flex items-center justify-center">
            {enrolling ? (
              <KeyRound className="w-7 h-7 text-mv-plum" />
            ) : (
              <Fingerprint className="w-7 h-7 text-mv-plum" />
            )}
          </div>

          <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] font-semibold text-mv-rose mb-3">
            <ShieldCheck className="w-3.5 h-3.5" />
            Step 2 of 2
          </span>

          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum mb-3">
            {enrolling ? 'Set up your passkey' : 'Confirm it is you'}
          </h1>

          <p className="text-sm text-mv-ink/65 leading-relaxed mb-7">
            {enrolling
              ? 'Your password got you this far. Add a passkey — your fingerprint, face, or device PIN — and it becomes the key you use from now on.'
              : 'Your password checked out. Confirm with the passkey on this device to open your dashboard.'}
          </p>

          {error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-5 text-left">
              {error}
            </p>
          )}

          <Button
            onClick={enrolling ? handleEnrol : handleVerify}
            disabled={busy}
            className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
          >
            {busy ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {mode === 'checking' ? 'Checking your account…' : 'Waiting for your device…'}
              </>
            ) : enrolling ? (
              'Create my passkey'
            ) : (
              'Use my passkey'
            )}
          </Button>

          <button
            type="button"
            onClick={() => signOut({ callbackUrl: '/auth/c/login' })}
            className="mt-5 text-xs text-mv-ink/45 hover:text-mv-plum transition"
          >
            Not you? Sign out
          </button>
        </div>

        <p className="text-center text-xs text-mv-mist/50 mt-6 px-6 leading-relaxed">
          A passkey never leaves your device and cannot be phished or reused elsewhere.
        </p>
      </div>
    </div>
  )
}
