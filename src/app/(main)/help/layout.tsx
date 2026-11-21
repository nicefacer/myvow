import { LiveChatBubble } from '@/components/help/LiveChat'

/**
 * The Myvow Help Center, at /help.
 *
 * Every Help Center page carries the Chatwoot live-chat bubble. It only loads
 * for a viewer /api/support/live-chat says may chat (src/lib/chatwoot), so for
 * everyone else this adds a single small request and nothing on screen.
 */
export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <LiveChatBubble />
    </>
  )
}
