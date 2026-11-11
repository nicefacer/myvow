/**
 * Pages a signed-out visitor can read in full. The same set the sitemap's
 * STATIC_PAGES lists, plus the files crawlers fetch. The e2e sweep and the
 * performance budgets both walk this list, so a page added to the sitemap
 * should be added here too.
 */
export const PUBLIC_PAGES = [
  '/',
  '/about',
  '/programs',
  '/church',
  '/learn',
  '/events',
  '/shop',
  '/community',
  '/groups/directory',
  '/ambassador',
  '/contact',
  '/register',
  '/statement-of-faith',
  '/blog',
  '/legal',
  '/terms',
  '/site-terms',
  '/privacy',
  '/refund',
  '/responsible-ai',
] as const

/** The pages that convert. They get the tightest performance budget. */
export const KEY_PAGES = ['/', '/programs', '/church', '/learn', '/register', '/blog'] as const

/** Machine-readable files the get-found checklist depends on. */
export const CRAWLER_FILES = ['/robots.txt', '/sitemap.xml', '/llms.txt'] as const
