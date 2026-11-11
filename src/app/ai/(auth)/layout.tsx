import type { Metadata } from 'next'
import '../../globals.css'

export const metadata: Metadata = {
  title: 'ChatRestore',
  description: 'Account confirmation and password recovery for ChatRestore.',
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover' as const,
  themeColor: '#171717',
}

/**
 * ChatRestore's account pages -- the ones its own emails link to.
 *
 * These exist as a separate tree because the alternative was worse. The
 * confirmation and reset pages used to be served only from the main site's
 * (main) group, which wraps every child in MyVow's Header, Footer and
 * MobileNav. Reaching one of them from a ChatRestore email meant landing on a
 * page selling workshops, volunteering and the membership -- to someone who
 * had signed up for a model and may never have heard of MyVow.
 *
 * Deliberately carries no chrome at all: no nav, no footer, nothing to click
 * but the thing the page is for. Someone on this screen arrived from an email
 * with exactly one task, and a menu is an invitation to wander off mid-signup.
 *
 * The middleware serves these on chatrestore.<host> by rewriting /verify-email
 * to /ai/verify-email (CHATRESTORE_OWN_PATHS in src/middleware.ts). The API
 * endpoints behind them are NOT duplicated -- /api/auth/* stays shared, so
 * there is one captcha-guarded registration, one token mint and one token
 * consume for both products.
 */
export default function ChatRestoreAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#212121] p-4 font-sans text-[#ececec] antialiased">
      {children}
    </div>
  )
}
