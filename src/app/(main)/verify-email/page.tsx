import type { Metadata } from 'next'
import { brandForHeaders } from '@/lib/auth-brand'
import { VerifyEmailPanel } from '@/components/auth/VerifyEmailPanel'

export const metadata: Metadata = {
  // Reached with a one-time token. An indexed URL here is a leaked token.
  robots: { index: false, follow: true },
  title: 'Confirm your email - MyVow',
  description: 'Confirm the email address on your account.',
}

/**
 * The main site's confirmation screen.
 *
 * ChatRestore has its own at src/app/ai/(auth)/verify-email, so that a member
 * who signed up on chatrestore.<host> never sees MyVow's header and footer
 * around a page about a product they did not join. Both render the same panel;
 * the brand decides the copy and the sign-in destination.
 *
 * Read from the header rather than hardcoded, so this one page serves whoever
 * reaches it: the main site today, and any future host that shares it.
 */
export default async function VerifyEmailPage() {
  const brand = await brandForHeaders()

  return (
    <div className="min-h-screen flex items-center justify-center mv-gradient-mist p-4">
      <VerifyEmailPanel brand={brand} />
    </div>
  )
}
