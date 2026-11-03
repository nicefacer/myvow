import type { Metadata } from 'next'
import { brandForHeaders } from '@/lib/auth-brand'
import { ResetPasswordPanel } from '@/components/auth/ResetPasswordPanel'

export const metadata: Metadata = {
  title: 'Choose a new password - MyVow',
  description: 'Set a new password using the link from your reset email.',
}

/** The main site's reset form. ChatRestore's is in src/app/ai/(auth). */
export default async function ResetPasswordPage() {
  const brand = await brandForHeaders()

  return (
    <div className="min-h-screen flex items-center justify-center mv-gradient-mist p-4">
      <ResetPasswordPanel brand={brand} />
    </div>
  )
}
