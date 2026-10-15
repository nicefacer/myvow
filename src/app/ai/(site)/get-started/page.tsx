import type { Metadata } from 'next'
import { ChatRestoreLanding } from '@/components/chatrestore/ChatRestoreLanding'

export const metadata: Metadata = {
  title: 'ChatRestore — The Model Behind The Marriage',
  description:
    'ChatRestore is a purpose-built, scripture-anchored restoration model: a safety layer, a scripture vault, and structured guidance for every message — not a general-purpose chatbot.',
  openGraph: {
    title: 'ChatRestore — The Model Behind The Marriage',
    description:
      'A purpose-built, scripture-anchored AI model for marriage restoration. Safety-first, scripture-grounded, human-escalated.',
    type: 'website',
  },
}

/**
 * chatrestore.<host>/app for a signed-out visitor: middleware rewrites the
 * workspace route here rather than bouncing them straight to a login form.
 */
export default function ChatRestoreGetStartedPage() {
  return <ChatRestoreLanding />
}
