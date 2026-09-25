import { ReactNode } from 'react'
import { AuthProvider } from '@/components/auth-provider'

/**
 * `/account/*` (currently the contact-address gate) lives outside every
 * dashboard tree, so it does not inherit their SessionProvider. Its form calls
 * useSession().update() to refresh the token the moment an address is saved, and
 * without a provider here that throws at render. This layout supplies it.
 */
export default function AccountLayout({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>
}
