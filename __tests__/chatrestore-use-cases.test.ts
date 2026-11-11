/**
 * @jest-environment node
 */

/**
 * The use-case library, and the four ways a content module like this rots.
 *
 * 1. A card with no page, or a page with no card. The index renders from
 *    USE_CASES and the `[slug]` route resolves from it, so the only way they
 *    can disagree is a slug that is not a slug -- but generateStaticParams
 *    prerenders whatever is in the list, and a duplicate or empty slug there
 *    is a build-time collision rather than a visible mistake.
 *
 * 2. A half-written entry. These pages have a fixed shape -- situation, what
 *    it does, what comes back, how to start, what it will not do -- and a
 *    section rendering empty reads as a product with nothing to say about the
 *    hardest part. The `limits` list especially: a use-case page for a
 *    marriage-crisis product with an empty "what it will not do" is the one
 *    failure here that could actually hurt somebody.
 *
 * 3. An orphan. Nine pages nobody links to are nine pages nobody reads, so
 *    the subdomain's nav and footer are asserted to carry the index.
 *
 * 4. The off-site footer link losing its external marking, which is how a
 *    rel="noopener" disappears from a link to another company's domain.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  USE_CASES,
  USE_CASE_CATEGORIES,
  categoryOf,
  relatedUseCases,
  findUseCase,
  groupUseCasesByCategory,
} from '@/lib/chatrestore-use-cases'
import { FOOTER_LINKS } from '@/lib/footer-links'

const ROOT = join(__dirname, '..')
const source = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

describe('the use-case library', () => {
  it('has at least one use case per audience', () => {
    for (const { category, useCases } of groupUseCasesByCategory()) {
      expect({ category: category.id, count: useCases.length }).toEqual({
        category: category.id,
        count: useCases.length,
      })
      expect(useCases.length).toBeGreaterThan(0)
    }
  })

  it('lists no duplicate slug or title', () => {
    const slugs = USE_CASES.map((useCase) => useCase.slug)
    const titles = USE_CASES.map((useCase) => useCase.title)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(new Set(titles).size).toBe(titles.length)
  })

  it('uses url-safe slugs', () => {
    for (const useCase of USE_CASES) {
      expect(useCase.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    }
  })

  it('fills every section of the page shape, including the limits', () => {
    for (const useCase of USE_CASES) {
      expect(useCase.title.length).toBeGreaterThan(0)
      expect(useCase.tag.length).toBeGreaterThan(0)
      expect(useCase.summary.length).toBeGreaterThan(40)
      expect(useCase.situation.length).toBeGreaterThan(0)
      expect(useCase.pipeline.length).toBeGreaterThanOrEqual(3)
      expect(useCase.returns.length).toBeGreaterThanOrEqual(3)
      expect(useCase.openers.length).toBeGreaterThanOrEqual(2)
      // The half of the answer that stops someone waiting on software.
      expect(useCase.limits.length).toBeGreaterThanOrEqual(2)
      for (const stage of useCase.pipeline) {
        expect(stage.title.length).toBeGreaterThan(0)
        expect(stage.body.length).toBeGreaterThan(40)
      }
    }
  })

  it('belongs to a declared audience, and resolves back by slug', () => {
    const ids = USE_CASE_CATEGORIES.map((category) => category.id)
    for (const useCase of USE_CASES) {
      expect(ids).toContain(useCase.category)
      expect(categoryOf(useCase).id).toBe(useCase.category)
      expect(findUseCase(useCase.slug)).toBe(useCase)
    }
    expect(findUseCase('not-a-use-case')).toBeUndefined()
  })

  it('offers somewhere to go next, and never back to itself', () => {
    for (const useCase of USE_CASES) {
      const related = relatedUseCases(useCase)
      expect(related.length).toBeGreaterThan(0)
      expect(related.map((other) => other.slug)).not.toContain(useCase.slug)
    }
  })
})

describe('the pages that render it', () => {
  it('prerenders one path per use case', () => {
    const slugPage = source('src/app/ai/(site)/use-cases/[slug]/page.tsx')
    expect(slugPage).toContain('export function generateStaticParams')
    expect(slugPage).toContain('USE_CASES.map((useCase) => ({ slug: useCase.slug }))')
    // A missing slug is a 404 rather than a crash.
    expect(slugPage).toContain('notFound()')
  })

  it('prints the crisis numbers from the one place they are written down', () => {
    // Not retyped: the hotlines on a use-case page are the same three the
    // disclosure promises and the crisis lock shows.
    const slugPage = source('src/app/ai/(site)/use-cases/[slug]/page.tsx')
    expect(slugPage).toContain("from '@/lib/crisis-lock'")
    expect(slugPage).toContain('CRISIS_HOTLINES.map')
  })

  it('is reachable from the ChatRestore nav and footer', () => {
    expect(source('src/components/ai/AiSiteNav.tsx')).toContain("{ href: '/use-cases'")
    expect(source('src/app/ai/(site)/layout.tsx')).toContain("{ href: '/use-cases'")
  })

  it('is reachable from the main site footer', () => {
    const resources = FOOTER_LINKS.resources
    expect(resources.some((link) => link.href.endsWith('/use-cases'))).toBe(true)
  })
})

describe('the off-site footer link', () => {
  const googleLink = FOOTER_LINKS.resources.find((link) =>
    link.href.startsWith('https://www.google.com/preferences/source')
  )

  it('points at the preferred-sources setting for MyVow', () => {
    expect(googleLink).toBeDefined()
    expect(googleLink!.href).toBe('https://www.google.com/preferences/source?q=myvow')
  })

  it('is marked external, so the footers render it with rel="noopener noreferrer"', () => {
    expect(googleLink!.external).toBe(true)
    const footer = source('src/components/layout/footer.tsx')
    expect(footer).toContain('rel="noopener noreferrer"')
    expect(footer).toContain('link.external')
    expect(source('src/app/coach/(main)/layout.tsx')).toContain('l.external')
  })

  it('is the only external entry in the footer columns', () => {
    const external = [
      ...FOOTER_LINKS.ministry,
      ...FOOTER_LINKS.resources,
      ...FOOTER_LINKS.legal,
    ].filter((link) => link.external)
    expect(external).toHaveLength(1)
  })
})
