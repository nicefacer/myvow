import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from '@/components/auth/LoginForm'
import { trustWindowDays } from '@/lib/trusted-device'

export const metadata: Metadata = {
  title: 'Ambassador Portal · MyVow',
  description: 'Sign in to your MyVow ambassador dashboard.',
}

const BENEFITS = [
  { title: 'Track every referral', body: 'See clicks, conversions and earnings from the people you reach.' },
  { title: 'Share what matters', body: 'Ready-made links for ChatRestore, programs and events.' },
  { title: 'Publish your own voice', body: 'Draft blog posts and host events under the MyVow banner.' },
  { title: 'Get paid transparently', body: 'Monthly earnings you can see the working for.' },
]

export default function AmbassadorLoginPage() {
  return (
    <AuthShell
      portal="Ambassador Portal"
      headline="Carry this to the people who need it."
      benefits={BENEFITS}
      tone="forest"
      quote={{
        text: 'How beautiful are the feet of those who bring good news.',
        source: 'Romans 10:15',
      }}
    >
      <Suspense fallback={null}>
        <LoginForm
          trustDays={trustWindowDays()}
          title="Ambassador Portal"
          callbackUrl="/ambassador/dashboard"
        />
      </Suspense>
    </AuthShell>
  )
}
