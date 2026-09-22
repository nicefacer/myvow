import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from '@/components/auth/LoginForm'
import { isSsoEnabled } from '@/lib/auth'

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

export default function ClientLoginPage() {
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
          title="Member Portal"
          callbackUrl="/client/dashboard"
          registerHref="/register"
          ssoEnabled={isSsoEnabled()}
        />
      </Suspense>
    </AuthShell>
  )
}
