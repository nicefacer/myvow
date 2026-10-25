import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from '@/components/auth/LoginForm'
import { trustWindowDays } from '@/lib/trusted-device'
import { isSsoEnabled } from '@/lib/auth'
import { safeNextPath } from '@/lib/safe-next'

export const metadata: Metadata = {
  title: 'Member Portal · MyVow',
  description: 'Sign in to your MyVow member dashboard.',
}

const BENEFITS = [
  { title: 'ChatRestore, any hour', body: 'A scripture-anchored companion that answers at 2am without a waiting room.' },
  { title: 'A private journal', body: 'Track what you are carrying week to week, visible only to you.' },
  { title: 'The community', body: 'Walk alongside others in restoration, moderated and safe.' },
  { title: 'Real coaches when you need one', body: 'Escalate from AI to a trained human counsellor in a click.' },
]

export default async function ClientLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>
}) {
  // Honour a ?callbackUrl= only when it is a same-origin path; anything else
  // falls back to the member dashboard.
  const params = await searchParams
  const raw = Array.isArray(params.callbackUrl) ? null : (params.callbackUrl ?? null)
  const safeCallback = safeNextPath(raw)
  const callbackUrl = safeCallback ?? '/client/dashboard'
  // A first-time visitor sent here from a coach storefront has no account yet,
  // and registration before contact is mandatory, so carry the SAME validated
  // path on to /register rather than dropping them on a dashboard.
  //
  // Scope, precisely: /register uses ?next= for its "sign in instead" link, so
  // a visitor who already has an account returns to the storefront. It does NOT
  // yet survive the register POST or the email-verification round trip, so a
  // genuinely new account still lands on its role-based destination after
  // confirming. Closing that is pre-existing flow work, not this page's.
  //
  // Only a validated value is carried; the dashboard fallback is not worth a
  // ?next=, and /register re-validates with safeNextPath anyway.
  const registerHref = safeCallback
    ? `/register?next=${encodeURIComponent(safeCallback)}`
    : '/register'

  return (
    <AuthShell
      portal="Member Portal"
      headline="Your marriage, walked with — not judged."
      benefits={BENEFITS}
      tone="purple"
      quote={{
        text: 'Two are better than one, because they have a good reward for their labour.',
        source: 'Ecclesiastes 4:9',
      }}
    >
      <Suspense fallback={null}>
        <LoginForm
          trustDays={trustWindowDays()}
          title="Member Portal"
          callbackUrl={callbackUrl}
          registerHref={registerHref}
          ssoEnabled={isSsoEnabled()}
        />
      </Suspense>
    </AuthShell>
  )
}
