import type { Metadata } from "next"
import '../../globals.css'
import { CrisisSOSButton } from '@/components/coach/CrisisSOSButton'
import { CoachNav } from '@/components/coach/CoachNav'
import { mainSiteUrl } from '@/lib/site-urls'

export const metadata: Metadata = {
  title: "Matrimony+ | MyVow Marriage Coach",
  description: "A 24/7 AI-Powered Marriage Coach & Community Platform for Christian Couples",
}

export default function CoachLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
        <div className="flex flex-col min-h-screen bg-mv-mist-soft text-mv-ink font-sans antialiased">
          {/* Coach-specific Header */}
          <header className="sticky top-0 z-50 w-full border-b border-mv-plum/10 bg-mv-mist-soft/90 backdrop-blur shadow-sm">
            <div className="container mx-auto flex h-16 items-center justify-between px-4">
              <div className="flex items-center gap-2">
                <span className="text-2xl font-serif font-bold text-mv-plum">Matrimony<span className="text-mv-rose">+</span></span>
                <span className="text-xs font-semibold text-mv-plum/60 uppercase tracking-wider hidden sm:inline-block ml-2 border-l pl-2 border-mv-plum/20">by MyVow</span>
              </div>
              <CoachNav />
            </div>
          </header>

          {/* Main Content */}
          <main className="flex-1">
            {children}
          </main>

          {/* Coach-specific Footer */}
          <footer className="bg-mv-plum text-mv-mist/80 py-12">
            <div className="container mx-auto px-4 text-center">
              <p className="mb-4 text-mv-mist">Matrimony+ is a product of Restoring homes, one vow at a time.</p>
              <div className="flex justify-center gap-4 text-sm">
                <a href="/privacy" className="hover:text-mv-rose transition-colors">Privacy Policy</a>
                <a href="/terms" className="hover:text-mv-rose transition-colors">Terms of Service</a>
                <a href={mainSiteUrl()} className="hover:text-mv-rose transition-colors">Return to MyVow Main Site</a>
              </div>
            </div>
          </footer>
          <CrisisSOSButton />
        </div>
    </>
  )
}
