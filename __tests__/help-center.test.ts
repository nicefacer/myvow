/**
 * @jest-environment node
 *
 * The Myvow Help Center's content (src/lib/help) is authored as data. These
 * checks keep it honest: every slug is unique, every link lands on a page that
 * exists, every related article resolves, the text is plain ASCII as the
 * repository requires, and search finds what a reader types.
 */
import fs from 'fs'
import path from 'path'
import {
  HELP_CATEGORIES,
  POPULAR_ARTICLES,
  allHelpArticles,
  helpArticle,
  helpSearchIndex,
  resolveRelated,
  searchHelp,
} from '@/lib/help'
import { HELP_ICON_NAMES } from '@/components/help/icons'
import { CLIENT_WINDOW_HOURS } from '@/lib/escrow/ledger'
import { COUNSELOR_REPLY_HOURS } from '@/lib/escrow/claims'
import type { HelpBlock } from '@/lib/help/types'

const APP_DIR = path.join(__dirname, '..', 'src', 'app')

/** Every page route in src/app, as segment arrays, with route groups removed. */
function pageRoutes(): string[][] {
  const routes: string[][] = []
  function walk(dir: string, segments: string[]) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const name = entry.name
        const next = /^\(.*\)$/.test(name) ? segments : [...segments, name]
        walk(path.join(dir, name), next)
      } else if (entry.name === 'page.tsx' || entry.name === 'route.ts') {
        routes.push(segments)
      }
    }
  }
  walk(APP_DIR, [])
  return routes
}

const ROUTES = pageRoutes()

function routeExists(pathname: string): boolean {
  const parts = pathname.split('/').filter(Boolean)
  return ROUTES.some(
    (route) =>
      route.length === parts.length &&
      route.every((seg, i) => (seg.startsWith('[') && seg.endsWith(']')) || seg === parts[i])
  )
}

function textsOf(block: HelpBlock): string[] {
  switch (block.type) {
    case 'p':
    case 'h':
    case 'note':
      return [block.text]
    case 'steps':
    case 'list':
      return block.items
    case 'table':
      return [...block.head, ...block.rows.flat()]
  }
}

function allLinks(): { from: string; href: string }[] {
  const out: { from: string; href: string }[] = []
  for (const { category, article } of allHelpArticles()) {
    for (const block of article.blocks) {
      for (const text of textsOf(block)) {
        for (const m of text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
          out.push({ from: `${category.slug}/${article.slug}`, href: m[2] })
        }
      }
    }
  }
  return out
}

describe('Help Center content', () => {
  it('has unique category slugs that do not shadow the static /help pages', () => {
    const slugs = HELP_CATEGORIES.map((c) => c.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(slugs).not.toContain('contact')
    expect(slugs).not.toContain('search')
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9-]+$/)
  })

  it('has unique article slugs within each category', () => {
    for (const category of HELP_CATEGORIES) {
      const slugs = category.articles.map((a) => a.slug)
      expect(new Set(slugs).size).toBe(slugs.length)
      for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9-]+$/)
      expect(category.articles.length).toBeGreaterThan(0)
    }
  })

  it('gives every article a title, a summary and a body', () => {
    for (const { article } of allHelpArticles()) {
      expect(article.title.length).toBeGreaterThan(3)
      expect(article.summary.length).toBeGreaterThan(20)
      expect(article.blocks.length).toBeGreaterThan(0)
      expect(article.audience.length).toBeGreaterThan(0)
    }
  })

  it('uses only icons the icon map knows', () => {
    for (const category of HELP_CATEGORIES) expect(HELP_ICON_NAMES).toContain(category.icon)
  })

  it('is plain ASCII, as this repository requires', () => {
    const json = JSON.stringify(HELP_CATEGORIES)
    const offending = [...json].filter((ch) => ch.charCodeAt(0) > 127)
    expect(offending).toEqual([])
  })

  it('only links to pages that exist', () => {
    const broken: string[] = []
    for (const { from, href } of allLinks()) {
      if (href.startsWith('mailto:') || href.startsWith('https://') || href.startsWith('#')) continue
      expect(href.startsWith('/')).toBe(true)
      const pathname = href.split(/[?#]/)[0]
      if (pathname.startsWith('/help/')) {
        const [, , c, a] = pathname.split('/')
        const ok = a ? Boolean(helpArticle(c, a)) : c === 'contact' || HELP_CATEGORIES.some((x) => x.slug === c)
        if (!ok) broken.push(`${from} -> ${href}`)
        continue
      }
      if (!routeExists(pathname)) broken.push(`${from} -> ${href}`)
    }
    expect(broken).toEqual([])
  })

  it('resolves every related and popular reference', () => {
    for (const { category, article } of allHelpArticles()) {
      const refs = article.related ?? []
      const resolved = resolveRelated(refs)
      if (resolved.length !== refs.length) {
        throw new Error(`${category.slug}/${article.slug} has an unresolved related article: ${refs.join(', ')}`)
      }
    }
    expect(resolveRelated(POPULAR_ARTICLES)).toHaveLength(POPULAR_ARTICLES.length)
  })

  it('covers every support channel the Help Center offers', () => {
    const support = HELP_CATEGORIES.find((c) => c.slug === 'contact-support')!
    const slugs = support.articles.map((a) => a.slug)
    for (const slug of ['live-chat', 'submit-a-ticket', 'email', 'whatsapp', 'telegram']) {
      expect(slugs).toContain(slug)
    }
  })
})

describe('Help Center search', () => {
  const index = helpSearchIndex()

  it('indexes every article', () => {
    expect(index).toHaveLength(allHelpArticles().length)
  })

  it.each([
    ['reset password', '/help/account-and-security/reset-your-password'],
    ['quick exit', '/help/chatrestore/quick-exit'],
    ['whatsapp', '/help/contact-support/whatsapp'],
    ['refund', '/help/orders-and-payments/refunds'],
    ['invite code', '/help/community/groups'],
    ['payout', '/help/for-coaches/earnings-and-payouts'],
  ])('finds %s', (query, href) => {
    const hrefs = searchHelp(index, query).map((r) => r.href)
    expect(hrefs).toContain(href)
  })

  it('ranks a title match first', () => {
    expect(searchHelp(index, 'telegram')[0].href).toBe('/help/contact-support/telegram')
  })

  it('returns nothing for an empty or one-letter query, or a word nowhere in the content', () => {
    expect(searchHelp(index, '')).toEqual([])
    expect(searchHelp(index, 'a')).toEqual([])
    expect(searchHelp(index, 'zzqxjv')).toEqual([])
  })
})

describe('Help Center figures match the code that enforces them', () => {
  // The escrow and claim windows live in modules that also talk to the
  // database, so the articles state them as text and this pins the text.
  const text = (c: string, a: string) => JSON.stringify(helpArticle(c, a)!.article.blocks)

  it('states the buyer confirmation window', () => {
    expect(text('orders-and-payments', 'how-payment-protection-works')).toContain(`${CLIENT_WINDOW_HOURS} hours`)
    expect(text('for-coaches', 'bookings-and-delivery')).toContain(`${CLIENT_WINDOW_HOURS} hours`)
  })

  it('states the seller reply window on a claim', () => {
    expect(text('orders-and-payments', 'raise-a-claim')).toContain(`${COUNSELOR_REPLY_HOURS} hours`)
  })
})
