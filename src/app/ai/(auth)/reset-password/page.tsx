import type { Metadata } from 'next'
import { ResetPasswordPanel } from '@/components/auth/ResetPasswordPanel'

export const metadata: Metadata = {
  title: 'Choose a new password - ChatRestore',
  description: 'Set a new ChatRestore password using the link from your email.',
}

export default function ChatRestoreResetPasswordPage() {
  return <ResetPasswordPanel brand="CHATRESTORE" tone="dark" />
}
