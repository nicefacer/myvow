'use client'

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react'

const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: 'Admin Dashboard',
  ADMIN: 'Admin Dashboard',
  STAFF: 'Staff Dashboard',
  COACH: 'Coach Dashboard',
  VOLUNTEER: 'Ambassador Dashboard',
  MEMBER: 'Member Dashboard',
}

const ROLE_HOME: Record<string, string> = {
  SUPER_ADMIN: '/admin',
  ADMIN: '/admin',
  STAFF: '/staff/dashboard',
  COACH: '/coach/provider-dashboard',
  VOLUNTEER: '/ambassador/dashboard',
  MEMBER: '/client/dashboard',
}

/**
 * Confirmation screen shown once both factors are satisfied, so the user sees
 * that they are signed in and where they are being taken — instead of a silent
 * jump straight into a dashboard.
 */
export function SignInWelcome() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [name, setName] = useState<string | null>(null)
  const [role, setRole] = useState<string>('MEMBER')
  const [countdown, setCountdown] = useState(4)

  const callbackUrl = searchParams.get('callbackUrl')
  const destination = callbackUrl || ROLE_HOME[role] || '/client/dashboard'
  const label = ROLE_LABEL[role] ?? 'your dashboard'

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
        setName(data.user?.firstName ?? null)
        setRole(data.user?.role ?? 'MEMBER')
      } catch {
        /* fall through to the manual continue button */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [router])

  // Gentle auto-advance; the button below is always available.
  useEffect(() => {
    if (countdown <= 0) {
      router.replace(destination)
      return
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [countdown, destination, router])

  return (
    <div className="min-h-screen mv-gradient-hero flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="rounded-3xl bg-white shadow-2xl shadow-black/20 p-8 sm:p-10 text-center">
          <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-leaf-50 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-mv-leaf" />
          </div>

          <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] font-semibold text-mv-leaf mb-3">
            <ShieldCheck className="w-3.5 h-3.5" />
            Both factors confirmed
          </span>

          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum mb-3">
            {name ? `You are signed in, ${name}.` : 'You are signed in.'}
          </h1>

          <p className="text-sm text-mv-ink/65 leading-relaxed mb-8">
            Your password and your passkey both checked out. We are taking you to your{' '}
            <span className="font-semibold text-mv-plum">{label}</span>.
          </p>

          <Button
            onClick={() => router.replace(destination)}
            className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
          >
            Continue to {label}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>

          <p className="text-xs text-mv-ink/40 mt-4">
            Taking you there automatically in {countdown}s…
          </p>

          <Link
            href="/"
            className="inline-block mt-5 text-xs text-mv-ink/45 hover:text-mv-plum transition"
          >
            Back to the main site
          </Link>
        </div>
      </div>
    </div>
  )
}
