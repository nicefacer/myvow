/**
 * Help Center search. Kept apart from src/lib/help/index.ts so the client
 * search box imports this small module and not every article.
 */

export interface HelpSearchEntry {
  href: string
  title: string
  summary: string
  category: string
  /** Lowercased title, keywords, summary and body, for matching. */
  title_l: string
  keywords_l: string
  body_l: string
}

/**
 * Ranks entries for a query: every word must appear somewhere; a title hit
 * scores highest, then a keyword, then the body. Pure, so the same function
 * runs on the client and in tests.
 */
export function searchHelp(index: HelpSearchEntry[], query: string, limit = 12): HelpSearchEntry[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9@.+-]+/)
    .filter((w) => w.length > 1)
  if (words.length === 0) return []

  const scored: { entry: HelpSearchEntry; score: number }[] = []
  for (const entry of index) {
    let score = 0
    let all = true
    for (const w of words) {
      const inTitle = entry.title_l.includes(w)
      const inKeywords = entry.keywords_l.includes(w)
      const inBody = entry.body_l.includes(w)
      if (!inTitle && !inKeywords && !inBody) {
        all = false
        break
      }
      score += (inTitle ? 10 : 0) + (inKeywords ? 6 : 0) + (inBody ? 1 : 0)
    }
    if (all) scored.push({ entry, score })
  }
  return scored
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    .slice(0, limit)
    .map((s) => s.entry)
}
