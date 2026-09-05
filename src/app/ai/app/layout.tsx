import type { Metadata } from 'next'
import '../../globals.css'
import { AuthProvider } from '@/components/auth-provider'

export const metadata: Metadata = {
  title: 'ChatRestore',
  description: 'Your ChatRestore workspace.',
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover' as const,
  themeColor: '#212121',
}

/**
 * The workspace shell. Deliberately carries none of the marketing site's
 * chrome — the app fills the viewport, ChatGPT-style, and manages its own
 * scrolling regions.
 */
export default function AiAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <div className="h-[100dvh] overflow-hidden bg-[#212121] font-sans text-[#ececec] antialiased">
        {children}
      </div>
    </AuthProvider>
  )
}
