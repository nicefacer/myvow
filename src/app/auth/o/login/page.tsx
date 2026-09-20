import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from '@/components/auth/LoginForm'

export const metadata: Metadata = {
  title: 'Coach Portal · MyVow',
  description: 'Coach sign-in for MyVow.',
}

const BENEFITS = [
  { title: 'ChatRestore holds the gaps', body: 'Clients are supported between sessions, not left waiting.' },
  // Written as a present feature; there is no session-note or handoff model
  // anywhere in the schema, so it says what it is.
  { title: 'Session summaries (planned)', body: 'Structured summaries instead of raw transcripts. Not built yet.' },
  { title: 'Your own forum', body: 'A private community space for the couples you serve.' },
  { title: 'Earnings you control', body: 'Set your rates, track payouts, own your practice.' },
]

export default function CoachLoginPage() {
  return (
    <AuthShell
      portal="Coach Portal"
      headline="Hold more couples without burning out."
      benefits={BENEFITS}
      tone="ink"
      quote={{
        text: 'Bear one another’s burdens, and so fulfil the law of Christ.',
        source: 'Galatians 6:2',
      }}
    >
      <Suspense fallback={null}>
        <LoginForm
          title="Coach Portal"
          callbackUrl="/coach/provider-dashboard"
          registerHref="/register"
        />
      </Suspense>
    </AuthShell>
  )
}
