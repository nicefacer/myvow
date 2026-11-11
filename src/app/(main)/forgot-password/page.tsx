import type { Metadata } from 'next'
import { brandForHeaders } from '@/lib/auth-brand'
import { ForgotPasswordPanel } from '@/components/auth/ForgotPasswordPanel'

export const metadata: Metadata = {
  // Credential flow. No search intent, and nothing to rank.
  robots: { index: false, follow: true },
  title: 'Reset your password - MyVow',
  description: 'Request a link to choose a new password.',
}

/** The main site's reset request. ChatRestore's is in src/app/ai/(auth). */
export default async function ForgotPasswordPage() {
  const brand = await brandForHeaders()

  return (
    <div className="min-h-screen flex items-center justify-center mv-gradient-mist p-4">
      <ForgotPasswordPanel brand={brand} />
    </div>
  )
}
