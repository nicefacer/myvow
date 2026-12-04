/**
 * The shape of the Myvow Help Center's content.
 *
 * Articles are authored in this repository (src/lib/help/content/*), reviewed
 * like code, and rendered by src/components/help/ArticleBody.tsx. Inline text
 * supports two marks and nothing else:
 *
 *   **bold**              for a button or menu label the reader looks for
 *   [label](/path)        for a link; internal paths only, or mailto:/https:
 *
 * Every internal link is checked by __tests__/help-center.test.ts against the
 * routes that exist in src/app, so an article cannot send a reader to a 404.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type HelpAudience = 'everyone' | 'member' | 'coach' | 'ambassador' | 'staff' | 'church' | 'admin'

export type HelpBlock =
  /** A paragraph. */
  | { type: 'p'; text: string }
  /** A sub-heading inside the article. */
  | { type: 'h'; text: string }
  /** Numbered, step-by-step instructions. */
  | { type: 'steps'; items: string[] }
  /** An unordered list. */
  | { type: 'list'; items: string[] }
  /** A callout. `safety` is for crisis and wellbeing notes and is styled to be seen. */
  | { type: 'note'; tone: 'info' | 'tip' | 'warning' | 'safety'; text: string }
  /** A two-column table: a term and what it means. */
  | { type: 'table'; head: [string, string]; rows: [string, string][] }

export interface HelpArticle {
  slug: string
  title: string
  /** One or two sentences: shown in listings and as the meta description. */
  summary: string
  audience: HelpAudience[]
  /** Extra words a reader might search for that are not in the title. */
  keywords?: string[]
  blocks: HelpBlock[]
  /** `category/article` slugs. */
  related?: string[]
}

export interface HelpCategory {
  slug: string
  title: string
  description: string
  /** A lucide-react icon name, resolved in src/components/help/icons.ts. */
  icon: string
  articles: HelpArticle[]
}
