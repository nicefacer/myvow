import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { RegisterForm } from '@/components/auth/RegisterForm'

/**
 * ChatRestore's own sign-up, served at chatrestore.<host>/signup.
 *
 * The counterpart to /login on this host: a new visitor creates a ChatRestore
 * account here rather than being sent through the membership sign-up. The form
 * is the shared one (src/components/auth/RegisterForm.tsx) so there is one
 * captcha-guarded registration POST, not two; only the copy and the sign-in
 * link differ.
 *
 * Creating an account here does not enrol anyone in the MyVow membership.
 * ChatRestore's tiers are its own and the free tier is a real tier, so what
 * happens after confirming an address is the workspace, not a paywall.
 */
export const metadata: Metadata = {
  title: 'Create your account · ChatRestore',
  description:
    'Create a ChatRestore account to use Restore, the scripture-anchored marriage-counselling model.',
}

const BENEFITS = [
  {
    title: 'Start free',
    body: 'The free tier is a real tier. Crisis escalation is never behind a paywall.',
  },
  {
    title: 'Restore, the first weight',
    body: 'Trained for marriage counselling, with a fixed answer shape it cannot break.',
  },
  {
    title: 'Your conversations are not training data',
    body: 'Not unless you opt in, and not until a curator has approved them.',
  },
  {
    title: 'A human when you need one',
    body: 'Escalate from the model to a trained counsellor in a click.',
  },
]

export default function ChatRestoreSignUpPage() {
  return (
    <AuthShell
      portal="ChatRestore"
      headline="Start where you are. Not where you think you should be."
      benefits={BENEFITS}
      tone="ink"
      quote={{
        text: 'By wisdom a house is built, and through understanding it is established.',
        source: 'Proverbs 24:3',
      }}
    >
      <Suspense fallback={null}>
        <RegisterForm
          signInPath="/login"
          heading="Create your ChatRestore account"
          subheading="We will email you a link to confirm your address. Starting is free."
        />
      </Suspense>
    </AuthShell>
  )
}
