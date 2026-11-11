import type { Metadata } from 'next'
import Link from 'next/link'
import '../../globals.css'
import { AiSiteNav } from '@/components/ai/AiSiteNav'
import { LEGAL_LINKS, type FooterLink } from '@/lib/footer-links'
import { mainSiteUrl } from '@/lib/site-urls'

export const metadata: Metadata = {
  title: {
    default: 'ChatRestore — a restoration model, not a chatbot',
    template: '%s | ChatRestore',
  },
  description:
    'ChatRestore is a purpose-built, scripture-anchored model for marriage restoration: a deterministic safety layer, a cited Scripture Vault, and structured guidance on every response.',
}

/** The main site, reachable from the AI subdomain's footer. */
const MAIN_SITE = mainSiteUrl()

const FOOTER_GROUPS: { heading: string; links: readonly FooterLink[] }[] = [
  {
    heading: 'Product',
    links: [
      { href: '/about', label: 'About ChatRestore' },
      { href: '/use-cases', label: 'Use cases' },
      { href: '/model', label: 'Model & benchmarks' },
      { href: '/pricing', label: 'Pricing' },
      { href: '/app', label: 'Open the workspace' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { href: '/blog', label: 'Blog & announcements' },
      { href: '/milestones', label: 'Milestones' },
      { href: '/funding', label: 'Funding' },
    ],
  },
  // Relative, and correct on this host: every path in LEGAL_LINKS is in
  // SHARED_PATHS, so chatrestore.<host>/license serves the policy itself
  // rather than being rewritten into /ai/license and 404ing. The Product and
  // Company paths above are this subdomain's own pages, which is why they are
  // relative for a different reason.
  { heading: 'Legal', links: LEGAL_LINKS },
]

export default function AiSiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-mv-ink font-sans text-white antialiased">
      <AiSiteNav />

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">{children}</main>

      <footer className="border-t border-white/10 bg-mv-ink">
        <div className="container mx-auto grid gap-10 px-4 py-14 md:grid-cols-3 lg:grid-cols-5">
          <div className="md:col-span-3 lg:col-span-2">
            <p className="font-serif text-xl font-bold text-white">
              Chat<span className="text-mv-rose">Restore</span>
            </p>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/55">
              A scripture-anchored restoration model. Built on Qwen3.6-35B-A3B, aligned by licensed
              counsellors, and wrapped in a safety layer that runs before the model does.
            </p>
          </div>

          {FOOTER_GROUPS.map((group) => (
            <div key={group.heading}>
              <p className="text-xs font-semibold uppercase tracking-wider text-white/70">
                {group.heading}
              </p>
              <ul className="mt-4 space-y-2.5">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="text-sm text-white/65 hover:text-mv-rose">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t border-white/10">
          <div className="container mx-auto flex flex-col gap-3 px-4 py-6 text-xs text-white/45 sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} MyVow. Restoring homes, one vow at a time.</p>
            <div className="flex flex-wrap gap-4">
              <Link href="/privacy" className="hover:text-mv-rose">
                Privacy
              </Link>
              <Link href="/terms" className="hover:text-mv-rose">
                Terms
              </Link>
              <a href={MAIN_SITE} className="hover:text-mv-rose">
                MyVow main site
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}
