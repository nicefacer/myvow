import Link from 'next/link'
import { ArrowRight, LifeBuoy, ShieldAlert } from 'lucide-react'
import { pageMetadata } from '@/lib/seo'
import { HELP_CATEGORIES, HELP_CENTER_NAME, POPULAR_ARTICLES, helpSearchIndex, resolveRelated } from '@/lib/help'
import { HelpSearch } from '@/components/help/HelpSearch'
import { helpIcon } from '@/components/help/icons'
import { CRISIS_HOTLINES } from '@/lib/crisis-lock'

export const metadata = pageMetadata({
  title: HELP_CENTER_NAME,
  description:
    'Step-by-step guides to every part of MyVow: your account, ChatRestore, the journal, community, coaching, payments and claims, and how to reach support.',
  path: '/help',
  keywords: ['myvow help', 'myvow support', 'how to use myvow', 'chatrestore help'],
})

export default function HelpHomePage() {
  const popular = resolveRelated(POPULAR_ARTICLES)
  const articleCount = HELP_CATEGORIES.reduce((n, c) => n + c.articles.length, 0)

  return (
    <>
      <section className="bg-gradient-to-br from-rose-50 to-blue-50 px-4 py-16 md:py-20">
        <div className="container mx-auto max-w-3xl text-center">
          <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-plum-700">{HELP_CENTER_NAME}</p>
          <h1 className="mb-4 font-serif text-4xl font-bold text-slate-900 md:text-5xl">How can we help?</h1>
          <p className="mb-8 text-lg text-slate-600">
            {articleCount} step-by-step guides to everything on MyVow. Search, or pick a topic below.
          </p>
          <HelpSearch index={helpSearchIndex()} />
        </div>
      </section>

      <section className="px-4 py-14">
        <div className="container mx-auto max-w-6xl">
          <h2 className="mb-6 font-serif text-2xl font-bold text-slate-900">Browse by topic</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {HELP_CATEGORIES.map((category) => {
              const Icon = helpIcon(category.icon)
              return (
                <li key={category.slug}>
                  <Link
                    href={`/help/${category.slug}`}
                    className="group flex h-full gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-plum-300 hover:shadow-md"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-plum-800">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block font-semibold text-slate-900 group-hover:text-plum-800">{category.title}</span>
                      <span className="mt-1 block text-sm text-slate-600">{category.description}</span>
                      <span className="mt-2 block text-xs font-medium text-plum-700">
                        {category.articles.length} article{category.articles.length === 1 ? '' : 's'}
                      </span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      </section>

      <section className="bg-slate-50 px-4 py-14">
        <div className="container mx-auto grid max-w-6xl gap-10 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h2 className="mb-6 font-serif text-2xl font-bold text-slate-900">Popular articles</h2>
            <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
              {popular.map(({ category, article }) => (
                <li key={`${category.slug}/${article.slug}`}>
                  <Link
                    href={`/help/${category.slug}/${article.slug}`}
                    className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-rose-50"
                  >
                    <span>
                      <span className="block font-medium text-slate-900">{article.title}</span>
                      <span className="block text-sm text-slate-600">{article.summary}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-plum-700" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <aside className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <LifeBuoy className="mb-3 h-6 w-6 text-plum-800" aria-hidden="true" />
              <h2 className="mb-2 text-lg font-semibold text-slate-900">Still need help?</h2>
              <p className="mb-4 text-sm text-slate-600">
                Chat with us live, send a ticket, email, or message us on WhatsApp or Telegram.
              </p>
              <Link
                href="/help/contact"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-plum-800 px-5 py-2.5 text-sm font-medium text-white hover:bg-plum-900"
              >
                Contact support <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6" role="note">
              <p className="mb-2 flex items-center gap-2 font-semibold text-amber-900">
                <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" /> If you need help now
              </p>
              <p className="mb-3 text-sm text-amber-900">
                MyVow support is not an emergency service and is not monitored overnight.
              </p>
              <ul className="space-y-1.5 text-sm text-amber-900">
                {CRISIS_HOTLINES.map((line) => (
                  <li key={line.number}>
                    <a href={line.href} className="font-semibold underline">
                      {line.number}
                    </a>{' '}
                    {line.label}
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      </section>
    </>
  )
}
