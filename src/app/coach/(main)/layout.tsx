import type { Metadata } from "next"
import '../../globals.css'
import { PanicAnchor } from '@/components/chatrestore/PanicAnchor'
import { CoachNav } from '@/components/coach/CoachNav'
import { mainSiteUrl, mainSiteHref } from '@/lib/site-urls'
import { FOOTER_LINKS } from '@/lib/footer-links'

export const metadata: Metadata = {
  title: "Matrimony+ | MyVow Marriage Coach",
  description: "A 24/7 AI-Powered Marriage Coach & Community Platform for Christian Couples",
}

/**
 * The main site's footer columns, made absolute: this footer is served on
 * coach.<host>, where a relative main-site path would be rewritten into /coach.
 */
const MAIN_FOOTER_GROUPS = [
  { heading: 'Ministry', links: FOOTER_LINKS.ministry },
  { heading: 'Resources', links: FOOTER_LINKS.resources },
  { heading: 'Legal', links: FOOTER_LINKS.legal },
].map((group) => ({
  ...group,
  links: group.links.map((l) => ({ ...l, href: l.href.startsWith('/') ? mainSiteHref(l.href) : l.href })),
}))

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
                <span className="text-2xl font-serif font-bold text-mv-plum">Matrimony<span className="text-mv-rose-ink">+</span></span>
                <span className="text-xs font-semibold text-mv-plum/75 uppercase tracking-wider hidden sm:inline-block ml-2 border-l pl-2 border-mv-plum/20">by MyVow</span>
              </div>
              <CoachNav />
            </div>
          </header>

          {/* Main Content */}
          <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
            {children}
          </main>

          {/* Coach-specific Footer */}
          <footer className="bg-mv-plum text-mv-mist/80 py-12">
            <div className="container mx-auto px-4 text-center">
              <nav aria-label="MyVow" className="mb-10 grid gap-8 text-left sm:grid-cols-3">
                {MAIN_FOOTER_GROUPS.map((group) => (
                  <div key={group.heading}>
                    <p className="mb-3 text-sm font-semibold text-mv-mist">{group.heading}</p>
                    <ul className="space-y-2 text-sm">
                      {group.links.map((l) => (
                        <li key={l.label}>
                          <a
                            href={l.href}
                            {...(l.external
                              ? { target: '_blank', rel: 'noopener noreferrer' }
                              : {})}
                            className="hover:text-mv-rose-soft transition-colors"
                          >
                            {l.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </nav>
              <p className="mb-4 text-mv-mist">Matrimony+ is a product of MyVow Global Tech Corporation PBS.</p>
              <div className="flex flex-wrap justify-center gap-4 text-sm">
                <a href="/privacy" className="hover:text-mv-rose-soft transition-colors">Privacy Policy</a>
                <a href="/terms" className="hover:text-mv-rose-soft transition-colors">Terms of Service</a>
                <a href={mainSiteUrl()} className="hover:text-mv-rose-soft transition-colors">Return to MyVow Main Site</a>
              </div>
            </div>
          </footer>
          <PanicAnchor />
        </div>
    </>
  )
}
