import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from '@/components/auth/LoginForm'
import { trustWindowDays } from '@/lib/trusted-device'

export const metadata: Metadata = {
  title: 'Admin Portal · MyVow',
  description: 'Administrator sign-in for MyVow.',
}

const BENEFITS = [
  { title: 'Full oversight', body: 'Users, coaches, staff, payroll, orders and reporting in one place.' },
  { title: 'ChatRestore quality control', body: 'Review model output, escalated cases and moderation queues.' },
  { title: 'Content approval', body: 'Nothing reaches the public site without passing your desk.' },
  { title: 'Audited by default', body: 'Every privileged action is written to the audit log.' },
]

export default function AdminLoginPage() {
  return (
    <AuthShell
      portal="Admin Portal"
      headline="Every lever, one console."
      benefits={BENEFITS}
      tone="rose"
      quote={{
        text: 'Let all things be done decently and in order.',
        source: '1 Corinthians 14:40',
      }}
    >
      <Suspense fallback={null}>
        <LoginForm
          trustDays={trustWindowDays()}
          title="Admin Portal"
          callbackUrl="/admin"
        />
      </Suspense>
    </AuthShell>
  )
}
