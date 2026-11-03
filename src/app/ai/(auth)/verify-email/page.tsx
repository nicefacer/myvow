import type { Metadata } from 'next'
import { VerifyEmailPanel } from '@/components/auth/VerifyEmailPanel'

export const metadata: Metadata = {
  title: 'Confirm your email - ChatRestore',
  description: 'Confirm the email address on your ChatRestore account.',
}

/**
 * Where ChatRestore's verification email lands.
 *
 * The brand is pinned rather than read from the header: this page is only ever
 * served from ChatRestore's own tree, so a header that said otherwise would
 * mean the router had gone wrong, and quietly rendering MyVow's copy would
 * hide that rather than fix it.
 */
export default function ChatRestoreVerifyEmailPage() {
  return <VerifyEmailPanel brand="CHATRESTORE" tone="dark" />
}
