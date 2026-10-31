import Link from 'next/link'
import { AlertTriangle, FileText } from 'lucide-react'
import { LEGAL_LINKS } from '@/lib/footer-links'
import { LEGAL } from '@/lib/legal'

interface LegalPageProps {
  title: string
  subtitle: string
  children: React.ReactNode
  /**
   * Replaces the "Last updated" line. LEGAL.lastUpdated dates the hand-written
   * policies in this repository; a document served from the disclosure ledger
   * carries its own date, and printing the repository's beside it would put
   * two disagreeing dates on one notice.
   */
  dateLine?: string
  /**
   * Whether this document prints the NEXT_PUBLIC_LEGAL_* entity details. The
   * unfinished-details banner says the page "shows placeholders"; on a
   * document that prints none of them that sentence is untrue.
   */
  usesEntityDetails?: boolean
  /**
   * This page's own path, dropped from the related-policies list. A policy
   * that lists itself under "Related policies" sends a reader in a circle.
   */
  selfHref?: string
}

/**
 * The cross-links at the foot of every policy. Read from the footer's own list
 * so a policy published into the footer cannot be missing from the related
 * links on its siblings; the hub is dropped because the hub's whole job is to
 * list these, and /contact because it is not a policy.
 */
const OTHER_POLICIES = LEGAL_LINKS.filter(
  (link) => link.href !== '/legal' && link.href !== '/contact'
)

/**
 * Shared chrome for the policy documents: title block, completeness
 * banner, prose styling, and cross-links.
 */
export function LegalPage({
  title,
  subtitle,
  children,
  dateLine,
  usesEntityDetails = true,
  selfHref,
}: LegalPageProps) {
  const related = OTHER_POLICIES.filter((policy) => policy.href !== selfHref)
  return (
    <div className="bg-mv-mist-soft min-h-screen">
      {/* Header */}
      <header className="mv-gradient-hero text-mv-mist">
        <div className="container px-4 py-14 sm:py-20 max-w-4xl">
          <span className="inline-flex items-center gap-2 rounded-full bg-mv-mist/10 backdrop-blur px-3.5 py-1.5 text-xs border border-mv-mist/15 mb-5">
            <FileText className="w-3 h-3 text-mv-rose" />
            Legal
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold mb-4">{title}</h1>
          <p className="text-mv-mist/75 text-base sm:text-lg leading-relaxed max-w-2xl">{subtitle}</p>
          <p className="text-mv-mist/50 text-sm mt-6">
            {dateLine ?? `Last updated: ${LEGAL.lastUpdated}`}
          </p>
        </div>
      </header>

      <div className="container px-4 py-12 sm:py-16 max-w-4xl">
        {usesEntityDetails && LEGAL.incomplete && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 sm:p-6 mb-10 flex gap-4">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-sm text-amber-900 leading-relaxed">
              <p className="font-semibold mb-1">This policy is not yet finalised.</p>
              <p>
                Operating-entity details are still unset ({LEGAL.missingFields.join(', ')}), so this
                document shows placeholders. Set the corresponding{' '}
                <code className="text-xs bg-amber-100 px-1 py-0.5 rounded">
                  NEXT_PUBLIC_LEGAL_*
                </code>{' '}
                environment variables, and have the text reviewed by a qualified lawyer in your
                jurisdiction, before relying on it.
              </p>
            </div>
          </div>
        )}

        <article
          className="prose prose-slate max-w-none
            prose-headings:font-serif prose-headings:text-mv-plum prose-headings:font-semibold
            prose-h2:text-2xl prose-h2:mt-12 prose-h2:mb-4 prose-h2:scroll-mt-24
            prose-h3:text-lg prose-h3:mt-8 prose-h3:mb-3
            prose-p:text-mv-ink/80 prose-p:leading-relaxed
            prose-li:text-mv-ink/80 prose-li:marker:text-mv-rose
            prose-strong:text-mv-plum
            prose-a:text-mv-plum prose-a:underline hover:prose-a:text-mv-rose"
        >
          {children}
        </article>

        {/* Cross-links */}
        <nav className="mt-14 pt-8 border-t border-mv-plum/10">
          <p className="text-sm font-semibold text-mv-plum mb-3">Related policies</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {related.map((policy) => (
              <li key={policy.href}>
                <Link
                  href={policy.href}
                  className="text-sm text-mv-ink/65 hover:text-mv-plum underline transition"
                >
                  {policy.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  )
}
