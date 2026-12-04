import Link from 'next/link'
import { notFound } from 'next/navigation'
import { headers } from 'next/headers'
import { ArrowRight, LifeBuoy } from 'lucide-react'
import { pageMetadata } from '@/lib/seo'
import { COMPANY } from '@/lib/company'
import { HELP_CENTER_NAME, helpArticle, resolveRelated } from '@/lib/help'
import { ArticleBody } from '@/components/help/ArticleBody'
import { HelpBreadcrumbs, breadcrumbJsonLd } from '@/components/help/HelpBreadcrumbs'
import { JsonLd } from '@/components/seo/JsonLd'
import type { HelpBlock } from '@/lib/help/types'

type Params = { params: Promise<{ category: string; article: string }> }

export async function generateMetadata({ params }: Params) {
  const { category, article } = await params
  const found = helpArticle(category, article)
  if (!found) return {}
  return pageMetadata({
    title: `${found.article.title} - ${HELP_CENTER_NAME}`,
    description: found.article.summary,
    path: `/help/${found.category.slug}/${found.article.slug}`,
    keywords: found.article.keywords,
    ogType: 'article',
  })
}

/** schema.org HowTo for an article whose first set of steps is the point of it. */
function howToJsonLd(title: string, summary: string, blocks: HelpBlock[]): object | null {
  const steps = blocks.find((b): b is Extract<HelpBlock, { type: 'steps' }> => b.type === 'steps')
  if (!steps) return null
  const strip = (t: string) => t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*/g, '')
  return {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: title,
    description: summary,
    step: steps.items.map((text, i) => ({ '@type': 'HowToStep', position: i + 1, text: strip(text) })),
  }
}

export default async function HelpArticlePage({ params }: Params) {
  const { category: c, article: a } = await params
  const found = helpArticle(c, a)
  if (!found) notFound()
  const { category, article } = found

  const nonce = (await headers()).get('x-nonce') ?? undefined
  const related = resolveRelated(article.related)
  const trail = [
    { href: '/help', label: HELP_CENTER_NAME },
    { href: `/help/${category.slug}`, label: category.title },
    { href: `/help/${category.slug}/${article.slug}`, label: article.title },
  ]
  const howTo = howToJsonLd(article.title, article.summary, article.blocks)

  return (
    <div className="container mx-auto max-w-6xl px-4 py-10 md:py-14">
      <JsonLd data={breadcrumbJsonLd(trail, COMPANY.siteOrigin)} nonce={nonce} />
      {howTo && <JsonLd data={howTo} nonce={nonce} />}
      <HelpBreadcrumbs items={[trail[0], trail[1], { label: article.title }]} />

      <div className="mt-6 grid gap-10 lg:grid-cols-[1fr_280px]">
        <article className="min-w-0">
          <header className="mb-8">
            <h1 className="font-serif text-3xl font-bold text-slate-900 md:text-4xl">{article.title}</h1>
            <p className="mt-3 text-lg text-slate-600">{article.summary}</p>
          </header>

          <ArticleBody blocks={article.blocks} />

          {related.length > 0 && (
            <section className="mt-12 border-t border-slate-200 pt-8">
              <h2 className="mb-4 font-serif text-xl font-semibold text-slate-900">Related articles</h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {related.map((r) => (
                  <li key={`${r.category.slug}/${r.article.slug}`}>
                    <Link
                      href={`/help/${r.category.slug}/${r.article.slug}`}
                      className="flex h-full items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 hover:border-plum-300"
                    >
                      <span>
                        <span className="block text-xs font-medium uppercase tracking-wide text-plum-700">{r.category.title}</span>
                        <span className="block font-medium text-slate-900">{r.article.title}</span>
                      </span>
                      <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-plum-700" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="mt-10 flex flex-col gap-4 rounded-2xl bg-rose-50 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <LifeBuoy className="h-6 w-6 shrink-0 text-plum-800" aria-hidden="true" />
              <p className="text-slate-700">
                <span className="font-semibold text-slate-900">Still stuck?</span> The MyVow team can help.
              </p>
            </div>
            <Link
              href="/help/contact"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-plum-800 px-5 py-2.5 text-sm font-medium text-white hover:bg-plum-900"
            >
              Contact support
            </Link>
          </div>
        </article>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <nav aria-label={`More in ${category.title}`} className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="mb-3 text-sm font-semibold text-slate-900">In {category.title}</p>
            <ul className="space-y-1 text-sm">
              {category.articles.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={`/help/${category.slug}/${item.slug}`}
                    aria-current={item.slug === article.slug ? 'page' : undefined}
                    className="block rounded-lg px-2 py-1.5 text-slate-600 hover:bg-rose-50 hover:text-plum-800 aria-[current=page]:bg-rose-50 aria-[current=page]:font-medium aria-[current=page]:text-plum-800"
                  >
                    {item.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      </div>
    </div>
  )
}
