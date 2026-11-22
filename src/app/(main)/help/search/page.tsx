import Link from 'next/link'
import { noindexMetadata } from '@/lib/seo'
import { HELP_CENTER_NAME, helpSearchIndex, searchHelp } from '@/lib/help'
import { HelpBreadcrumbs } from '@/components/help/HelpBreadcrumbs'
import { HelpSearch } from '@/components/help/HelpSearch'

/**
 * /help/search?q=... -- the search box's form target. With JavaScript the box
 * answers as you type and never submits; this page is what a reader without
 * JavaScript, or a shared link, gets. Not indexed: a results page is thin.
 */
export const metadata = noindexMetadata(`Search - ${HELP_CENTER_NAME}`)

type Props = { searchParams: Promise<{ q?: string | string[] }> }

export default async function HelpSearchPage({ searchParams }: Props) {
  const raw = (await searchParams).q
  const query = (Array.isArray(raw) ? raw[0] : raw)?.slice(0, 200) ?? ''
  const index = helpSearchIndex()
  const results = searchHelp(index, query, 30)

  return (
    <div className="container mx-auto max-w-4xl px-4 py-10 md:py-14">
      <HelpBreadcrumbs items={[{ href: '/help', label: HELP_CENTER_NAME }, { label: 'Search' }]} />
      <h1 className="mb-6 mt-6 font-serif text-3xl font-bold text-slate-900">Search the Help Center</h1>
      <HelpSearch index={index} initialQuery={query} />

      {query && (
        <section className="mt-10" aria-label="Results">
          <p className="mb-4 text-sm text-slate-600">
            {results.length} result{results.length === 1 ? '' : 's'} for &ldquo;{query}&rdquo;
          </p>
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
            {results.map((r) => (
              <li key={r.href}>
                <Link href={r.href} className="block px-5 py-4 hover:bg-rose-50">
                  <span className="block text-xs font-medium uppercase tracking-wide text-plum-700">{r.category}</span>
                  <span className="block font-medium text-slate-900">{r.title}</span>
                  <span className="block text-sm text-slate-600">{r.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
