import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthShell } from '@/components/auth/AuthShell'
import { LoginForm } from '@/components/auth/LoginForm'
import { trustWindowDays } from '@/lib/trusted-device'

export const metadata: Metadata = {
  title: 'Staff Portal · MyVow',
  description: 'Staff sign-in for MyVow.',
}

const BENEFITS = [
  { title: 'Your caseload', body: 'Beneficiaries, programs and case notes kept in one thread.' },
  { title: 'Escalations that reach you', body: 'Cases ChatRestore hands off arrive with full context.' },
  { title: 'Events and scheduling', body: 'Run workshops without a second spreadsheet.' },
  { title: 'Payroll and records', body: 'Your own employment records, always accessible.' },
]

export default function StaffLoginPage() {
  return (
    <AuthShell
      portal="Staff Portal"
      headline="The work behind the ministry."
      benefits={BENEFITS}
      tone="leaf"
      quote={{
        text: 'Whatever you do, work at it with all your heart.',
        source: 'Colossians 3:23',
      }}
    >
      <Suspense fallback={null}>
        <LoginForm
          trustDays={trustWindowDays()}
          title="Staff Portal"
          callbackUrl="/staff/dashboard"
        />
      </Suspense>
    </AuthShell>
  )
}
