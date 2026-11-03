import type { Metadata } from 'next'
import { ForgotPasswordPanel } from '@/components/auth/ForgotPasswordPanel'

export const metadata: Metadata = {
  title: 'Reset your password - ChatRestore',
  description: 'Request a link to choose a new ChatRestore password.',
}

export default function ChatRestoreForgotPasswordPage() {
  return <ForgotPasswordPanel brand="CHATRESTORE" tone="dark" />
}
