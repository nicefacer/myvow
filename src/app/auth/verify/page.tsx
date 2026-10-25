import type { Metadata } from 'next'
import { Suspense } from 'react'
import { CodeGate } from '@/components/auth/CodeGate'

export const metadata: Metadata = {
  title: 'Enter your code - MyVow',
  description: 'Second-factor code confirmation before entering your dashboard.',
}

export default function VerifyGatePage() {
  return (
    <Suspense fallback={null}>
      <CodeGate />
    </Suspense>
  )
}
