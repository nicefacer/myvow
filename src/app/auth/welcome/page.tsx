import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SignInWelcome } from '@/components/auth/SignInWelcome'

export const metadata: Metadata = {
  title: 'Signed in · MyVow',
  description: 'Confirmation that both authentication factors were satisfied.',
}

export default function SignInWelcomePage() {
  return (
    <Suspense fallback={null}>
      <SignInWelcome />
    </Suspense>
  )
}
