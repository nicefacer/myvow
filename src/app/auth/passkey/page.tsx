import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PasskeyGate } from '@/components/auth/PasskeyGate'

export const metadata: Metadata = {
  title: 'Confirm it is you · MyVow',
  description: 'Second-factor passkey confirmation before entering your dashboard.',
}

export default function PasskeyGatePage() {
  return (
    <Suspense fallback={null}>
      <PasskeyGate />
    </Suspense>
  )
}
