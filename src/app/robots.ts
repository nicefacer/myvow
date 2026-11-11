import type { MetadataRoute } from 'next'
import { COMPANY } from '@/lib/company'

/**
 * /robots.txt
 *
 * Until this existed the site shipped no crawl directives at all, which meant
 * every signed-in surface was fair game: /admin and its seventy pages, all
 * five dashboards, /account, the cart, the password-reset screens. A crawler
 * cannot authenticate, so what it indexes from those routes is a login
 * redirect or an empty shell -- dozens of near-identical thin pages on the
 * same host as the pages that are supposed to rank. That is the classic way a
 * site with good content ranks badly for it.
 *
 * Two groups below, and the split between them is deliberate.
 *
 * SEARCH AND ANSWER ENGINES ARE WELCOME. Googlebot, Bingbot and the fetchers
 * that answer engines use to cite a page (OAI-SearchBot, ChatGPT-User,
 * PerplexityBot, Claude's search fetcher) are allowed everywhere the public
 * is. `blog-seo.ts` exists specifically to be cited by those engines, and
 * blocking the fetcher that reads the page would undo it.
 *
 * TRAINING CRAWLERS ARE NOT. Section 4 of the Site Terms says collecting this
 * site's content to train or evaluate a machine-learning model is not
 * permitted, and that no robots file should be read as allowing it. A terms
 * clause with a silent robots.txt is a clause that is ignored in practice, so
 * the crawlers whose published purpose is training corpora are named and
 * disallowed here. This costs nothing in search: Google-Extended governs
 * Gemini training only and has no bearing on Googlebot or on ranking.
 *
 * Private paths are listed as prefixes rather than one wildcard because
 * robots.txt matching is prefix-based and an over-broad rule here would
 * quietly delist something public -- `/journal` must not take `/journal-*`
 * with it if such a page is ever added.
 */

/**
 * Routes a crawler must not index: everything behind a login, every
 * transactional step, and the one-time token pages.
 *
 * Note that disallowing a path is not a security control -- these routes are
 * all authorised server-side as well. It is an indexing control.
 */
const PRIVATE_PATHS = [
  // API surface and auth plumbing.
  '/api/',
  '/auth/',
  // The five role dashboards and the admin console.
  '/admin',
  '/client/dashboard',
  '/coach/provider-dashboard',
  '/staff/dashboard',
  '/ambassador/dashboard',
  '/church/dashboard',
  '/oversight/',
  '/ai/app',
  // Signed-in personal surfaces. Indexing these yields a login screen.
  '/account',
  '/journal',
  '/notifications',
  '/counselor/baa',
  // One-time token and credential flows. Never useful in a search result,
  // and a token in an indexed URL is a token in a public cache.
  '/verify-email',
  '/reset-password',
  '/forgot-password',
  '/newsletter/confirm',
  '/unauthorized',
  // Transactional steps. A cart or a confirmation page has no search intent.
  '/shop/cart',
  '/shop/confirmation',
  // Consent and private conversation surfaces.
  '/chatrestore/chat',
  '/chatrestore/consent',
  '/counseling/consent',
  // Internal planning pages that are already noindex in their metadata.
  '/roadmap',
  // Short-link redirector. The destinations are what should be indexed.
  '/r/',
  // On-site search results: infinite near-duplicate URLs off one template.
  '/search',
]

/**
 * Crawlers whose stated purpose is collecting text to train or evaluate a
 * model. Disallowed in full, matching section 4 of the Site Terms.
 *
 * Deliberately NOT in this list, because they fetch a page to cite it rather
 * than to train on it, and being cited is the point: OAI-SearchBot,
 * ChatGPT-User, PerplexityBot, Claude-SearchBot, Claude-User, Googlebot,
 * Bingbot, DuckDuckBot, Applebot.
 */
const TRAINING_CRAWLERS = [
  'GPTBot',
  'Google-Extended',
  'CCBot',
  'anthropic-ai',
  'ClaudeBot',
  'Applebot-Extended',
  'Meta-ExternalAgent',
  'meta-externalagent',
  'FacebookBot',
  'Bytespider',
  'Omgilibot',
  'Omgili',
  'Diffbot',
  'ImagesiftBot',
  'Scrapy',
  'PetalBot',
  'AI2Bot',
]

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Everyone not named below: the public site, minus what needs a login.
      {
        userAgent: '*',
        allow: '/',
        disallow: PRIVATE_PATHS,
      },
      // Training crawlers: nothing.
      {
        userAgent: TRAINING_CRAWLERS,
        disallow: '/',
      },
    ],
    // Both sitemaps. The blog keeps its own because it is generated from the
    // database and changes on a different cadence to the marketing pages.
    sitemap: [`${COMPANY.siteOrigin}/sitemap.xml`, `${COMPANY.siteOrigin}/blog/sitemap.xml`],
    host: COMPANY.siteOrigin,
  }
}
