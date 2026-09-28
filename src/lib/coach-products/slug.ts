/**
 * Product slug generation.
 *
 * A product's public URL is /meet-your-coach/<handle>/<slug>, and the slug is
 * unique per coach profile. These helpers are pure so the uniqueness rule can
 * be unit tested without a database; the repository layer supplies the existing
 * slugs it collides against.
 */

/**
 * Turn a title into a URL-safe slug: lower case, ASCII letters/digits, single
 * dashes between words, no leading/trailing dash. Non-ASCII characters are
 * dropped (the codebase transliterates non-ASCII in source anyway), so a title
 * that reduces to nothing falls back to "product".
 */
export function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .normalize('NFKD')
    // Strip combining marks left by the decomposition.
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base || 'product'
}

/**
 * A slug not already present in `existing`. On collision, append -2, -3, … until
 * free. Comparison is case-insensitive because slugs are always lower case.
 */
export function uniqueSlug(base: string, existing: Iterable<string>): string {
  const taken = new Set(Array.from(existing, (s) => s.toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  let n = 2
  while (taken.has(`${base}-${n}`.toLowerCase())) n += 1
  return `${base}-${n}`
}
