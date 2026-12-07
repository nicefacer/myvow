import Link from 'next/link'
import { notFound } from 'next/navigation'
import { headers } from 'next/headers'
import { ArrowRight } from 'lucide-react'
import { pageMetadata } from '@/lib/seo'
import { COMPANY } from '@/lib/company'
import { HELP_CENTER_NAME, helpCategory } from '@/lib/help'
import { helpIcon } from '@/components/help/icons'
import { HelpBreadcrumbs, breadcrumbJsonLd } from '@/components/help/HelpBreadcrumbs'
import { JsonLd } from '@/components/seo/JsonLd'

type Params = { params: Promise<{ category: string }> }

export async function generateMetadata({ params }: Params) {
  const { category: slug } = await params
  const category = helpCategory(slug)
  if (!category) return {}
  return pageMetadata({
    title: `${category.title} - ${HELP_CENTER_NAME}`,
    description: category.description,
    path: `/help/${category.slug}`,
  })
}

export default async function HelpCategoryPage({ params }: Params) {
  const { category: slug } = await params
  const category = helpCategory(slug)
  if (!category) notFound()

  const nonce = (await headers()).get('x-nonce') ?? undefined
  const Icon = helpIcon(category.icon)
  const trail = [
    { href: '/help', label: HELP_CENTER_NAME },
    { href: `/help/${category.slug}`, label: category.title },
  ]

  return (
    <div className="container mx-auto max-w-4xl px-4 py-10 md:py-14">
      <JsonLd data={breadcrumbJsonLd(trail, COMPANY.siteOrigin)} nonce={nonce} />
      <HelpBreadcrumbs items={[trail[0], { label: category.title }]} />

      <header className="mb-8 mt-6 flex gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-plum-800">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="font-serif text-3xl font-bold text-slate-900 md:text-4xl">{category.title}</h1>
          <p className="mt-2 text-slate-600">{category.description}</p>
        </div>
      </header>

      <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
        {category.articles.map((article) => (
          <li key={article.slug}>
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

      <p className="mt-8 text-sm text-slate-600">
        Did not find it?{' '}
        <Link href="/help/contact" className="font-medium text-plum-800 underline">
          Contact support
        </Link>
        .
      </p>
    </div>
  )
}
