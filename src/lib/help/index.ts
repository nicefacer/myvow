/**
 * The Myvow Help Center, served at /help.
 *
 * Content is authored in src/lib/help/content and listed here in the order the
 * home page shows it. Lookups and the search index are derived from this one
 * list, so adding an article is one edit.
 */
import type { HelpArticle, HelpBlock, HelpCategory } from '@/lib/help/types'
import type { HelpSearchEntry } from '@/lib/help/search'
import { GETTING_STARTED } from '@/lib/help/content/getting-started'
import { ACCOUNT } from '@/lib/help/content/account'
import { CHATRESTORE } from '@/lib/help/content/chatrestore'
import { JOURNAL } from '@/lib/help/content/journal'
import { COMMUNITY } from '@/lib/help/content/community'
import { COACHING, ORDERS } from '@/lib/help/content/coaching'
import { LEARNING } from '@/lib/help/content/learning'
import { FOR_COACHES } from '@/lib/help/content/for-coaches'
import { CHURCHES, STAFF_AND_AMBASSADORS } from '@/lib/help/content/partners'
import { CONTACT_SUPPORT } from '@/lib/help/content/support'

export const HELP_CENTER_NAME = 'Myvow Help Center'

export const HELP_CATEGORIES: readonly HelpCategory[] = [
  GETTING_STARTED,
  ACCOUNT,
  CHATRESTORE,
  JOURNAL,
  COMMUNITY,
  COACHING,
  ORDERS,
  LEARNING,
  FOR_COACHES,
  CHURCHES,
  STAFF_AND_AMBASSADORS,
  CONTACT_SUPPORT,
]

export function helpCategory(slug: string): HelpCategory | undefined {
  return HELP_CATEGORIES.find((c) => c.slug === slug)
}

export function helpArticle(
  categorySlug: string,
  articleSlug: string
): { category: HelpCategory; article: HelpArticle } | undefined {
  const category = helpCategory(categorySlug)
  const article = category?.articles.find((a) => a.slug === articleSlug)
  return category && article ? { category, article } : undefined
}

/** `category/article` -> its URL path. */
export function helpArticlePath(ref: string): string {
  return `/help/${ref}`
}

export interface HelpArticleRef {
  category: HelpCategory
  article: HelpArticle
}

export function allHelpArticles(): HelpArticleRef[] {
  return HELP_CATEGORIES.flatMap((category) => category.articles.map((article) => ({ category, article })))
}

export function resolveRelated(refs: string[] | undefined): HelpArticleRef[] {
  return (refs ?? [])
    .map((ref) => {
      const [c, a] = ref.split('/')
      return c && a ? helpArticle(c, a) : undefined
    })
    .filter((v): v is HelpArticleRef => Boolean(v))
}

/** The articles the home page features: the first things people ask. */
export const POPULAR_ARTICLES = [
  'getting-started/create-an-account',
  'getting-started/sign-in',
  'chatrestore/start-a-conversation',
  'chatrestore/quick-exit',
  'coaching/book-a-session',
  'orders-and-payments/raise-a-claim',
  'getting-started/plans-and-pricing',
  'contact-support/how-to-get-help',
]

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/** Plain text of an inline-marked string: drops **bold** marks and link targets. */
export function plainText(text: string): string {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*/g, '')
}

function blockText(block: HelpBlock): string {
  switch (block.type) {
    case 'p':
    case 'h':
    case 'note':
      return block.text
    case 'steps':
    case 'list':
      return block.items.join(' ')
    case 'table':
      return [...block.head, ...block.rows.flat()].join(' ')
  }
}

/** A compact index for client-side search, built at render time on the server. */
export function helpSearchIndex(): HelpSearchEntry[] {
  return allHelpArticles().map(({ category, article }) => ({
    href: helpArticlePath(`${category.slug}/${article.slug}`),
    title: article.title,
    summary: article.summary,
    category: category.title,
    title_l: article.title.toLowerCase(),
    keywords_l: (article.keywords ?? []).join(' ').toLowerCase(),
    body_l: plainText([article.summary, ...article.blocks.map(blockText)].join(' ')).toLowerCase(),
  }))
}

export { searchHelp, type HelpSearchEntry } from '@/lib/help/search'
