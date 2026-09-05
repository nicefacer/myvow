import { PendingMessageProvider } from '@/components/chatrestore/PendingMessageContext'

/**
 * Shared by the quick-start card and the chat screen so an opening message can
 * pass between them in memory, without touching browser storage.
 */
export default function MyVowAiLayout({ children }: { children: React.ReactNode }) {
  return <PendingMessageProvider>{children}</PendingMessageProvider>
}
