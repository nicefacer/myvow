import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from '@/components/auth/LoginForm'
import { trustWindowDays } from '@/lib/trusted-device'
import { isSsoEnabled } from '@/lib/auth'
import { safeNextPath } from '@/lib/safe-next'

/**
 * ChatRestore's own front door, served at chatrestore.<host>/login.
 *
 * ChatRestore is bought, priced and used on its own: someone arriving here
 * came for the model, not for the MyVow membership, and sending them to
 * /auth/c/login asked them to sign in to a product they had not asked for.
 * This page and /signup are that separate front door, on ChatRestore's own
 * host, and the /ai/app portal in middleware points here.
 *
 * What is shared, deliberately, is the identity itself: one email is one
 * person across MyVow, so a member who already has an account signs in here
 * with it rather than being made to keep two passwords. What is NOT shared is
 * the plan -- ChatRestore's tiers and fees are its own (MYVOW_AI_TIERS,
 * ChatRestoreSubscription), and nothing about creating an account here enrols
 * anyone in the membership.
 *
 * `hostHome` pins this host to /app, so a sign-in completed here lands in the
 * workspace whatever callbackUrl was asked for (src/lib/portal-home.ts).
 */
export const metadata: Metadata = {
  title: 'Sign in · ChatRestore',
  description: 'Sign in to ChatRestore, the scripture-anchored restoration model.',
}

const BENEFITS = [
  {
    title: 'Restore, the marriage-counselling weight',
    body: 'Not a general assistant with a verse bolted on. One model trained for this.',
  },
  {
    title: 'A safety layer that runs first',
    body: 'Abuse, self-harm and immediate danger are caught before the model answers.',
  },
  {
    title: 'Scripture it can actually cite',
    body: 'Every passage is checked against the text before you are shown it.',
  },
  {
    title: 'A human when you need one',
    body: 'Escalate from the model to a trained counsellor in a click.',
  },
]

export default async function ChatRestoreLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>
}) {
  // Honour a ?callbackUrl= only when it is a same-origin path; anything else
  // falls back to the workspace, which is all this host serves anyway.
  const params = await searchParams
  const raw = Array.isArray(params.callbackUrl) ? null : (params.callbackUrl ?? null)
  const safeCallback = safeNextPath(raw)
  const callbackUrl = safeCallback ?? '/app'

  // Carry the validated path on to sign-up, so someone who turns out not to
  // have an account is not dropped somewhere else after confirming.
  const registerHref = safeCallback
    ? `/signup?next=${encodeURIComponent(safeCallback)}`
    : '/signup'

  return (
    <AuthShell
      portal="ChatRestore"
      headline="The model that names the risk, and hands you to a person."
      benefits={BENEFITS}
      tone="ink"
      quote={{
        text: 'By wisdom a house is built, and through understanding it is established.',
        source: 'Proverbs 24:3',
      }}
    >
      <Suspense fallback={null}>
        <LoginForm
          title="Sign in to ChatRestore"
          callbackUrl={callbackUrl}
          registerHref={registerHref}
          registerPrompt="New to ChatRestore?"
          registerCta="Create an account"
          ssoEnabled={isSsoEnabled()}
          trustDays={trustWindowDays()}
        />
      </Suspense>
    </AuthShell>
  )
}
