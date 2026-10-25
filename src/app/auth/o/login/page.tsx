import type { Metadata } from 'next'
import { Suspense } from 'react'
import { headers } from 'next/headers'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from '@/components/auth/LoginForm'
import { trustWindowDays } from '@/lib/trusted-device'
import { coachSubdomainUrl } from '@/lib/portal-home'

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

export default async function CoachLoginPage() {
  // The application lives on the coach subdomain only, but this login page is
  // shared and can be opened on the main host too. Build an absolute coach-host
  // link so "Apply as a coach" resolves from either host instead of 404ing on
  // the main host.
  const requestHeaders = await headers()
  const applyHref = coachSubdomainUrl(
    requestHeaders.get('host'),
    '/coach/apply',
    requestHeaders.get('x-forwarded-proto')
  )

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
          trustDays={trustWindowDays()}
          title="Coach Portal"
          callbackUrl="/coach/provider-dashboard"
          registerHref={applyHref}
          registerPrompt="Want to coach with MyVow?"
          registerCta="Apply as a coach"
        />
      </Suspense>
    </AuthShell>
  )
}
