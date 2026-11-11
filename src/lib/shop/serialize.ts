/**
 * Decoding the Product table's two list columns.
 *
 * `Product.images` and `Product.tags` are both `String`, and -- this is the
 * part worth knowing -- they are NOT encoded the same way. `columns()` in
 * lib/shop/products.ts writes `images: JSON.stringify(input.images)` but
 * `tags: input.tags.join(',')`, and the two update paths do the same. So one
 * column holds a JSON array and the other holds a comma-separated list. A
 * reader that assumes either format alone is wrong half the time, which is why
 * `parseProductList` below accepts both rather than treating CSV as a legacy
 * curiosity.
 *
 * Nothing decoded either of them on the way out: `readShopProduct` returns the
 * raw row, both /api/products routes passed it straight through, and the
 * client's `Product` type in hooks/use-products.ts declares `images: string[]`
 * and `tags: string[]`. TypeScript believed the declaration and the data never
 * matched it, so every surface reading those two fields was indexing and
 * mapping over a string:
 *
 *   - `images[0]` yielded the character `[`, which became <Image src="[">,
 *     so the product thumbnail was a broken image everywhere it appeared.
 *   - `images.length > 1` was true for any non-empty JSON, so a thumbnail
 *     strip rendered one button per CHARACTER of the JSON.
 *   - `tags.length > 0` passed and `tags.map(...)` then threw, because a
 *     string has no `.map` -- taking the whole page down for any product that
 *     had tags.
 *
 * Decoding once, here, on the way out of the database is the fix. Both API
 * routes and the server-rendered product page go through it, so the shape the
 * `Product` type promises is the shape every consumer now receives.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** A row as the database holds it, before its list columns are decoded. */
export interface RawListColumns {
  images?: unknown
  tags?: unknown
}

/** The same row with its list columns decoded. */
export type WithParsedLists<T> = Omit<T, 'images' | 'tags'> & {
  images: string[]
  tags: string[]
}

/**
 * Either list encoding to a string array.
 *
 * Handles all four things these two columns hold: a JSON array (`images`), a
 * comma-separated list (`tags`), an empty string, and a value already decoded
 * into an array -- so this is safe to apply twice, which matters because the
 * server page and the API routes both reach for it.
 *
 * A malformed column yields a best-effort list rather than throwing. A product
 * with unreadable image JSON should still show its name and price.
 */
export function parseProductList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string')
  if (typeof raw !== 'string' || raw.trim() === '') return []

  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === 'string')
    // A JSON string is one entry; a number, boolean or object is not a list.
    if (typeof parsed === 'string' && parsed) return [parsed]
    return []
  } catch {
    // Not JSON at all. A comma-separated list is the other thing this has held.
    return raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
  }
}

/**
 * One row with `images` and `tags` decoded.
 *
 * Typed `T extends object` with the columns intersected into the parameter,
 * rather than `T extends RawListColumns`. With the constraint on T, a caller
 * passing a row literal that happens to carry neither column gives TypeScript
 * nothing to infer T from, so it falls back to `RawListColumns` and then
 * rejects every other property on the row as excess. This way T is inferred
 * from the row itself and the columns are merely permitted.
 */
export function withParsedLists<T extends object>(
  product: T & RawListColumns,
): WithParsedLists<T> {
  return {
    ...product,
    images: parseProductList(product.images),
    tags: parseProductList(product.tags),
  } as WithParsedLists<T>
}

/** Several rows with `images` and `tags` decoded. */
export function withParsedListsAll<T extends object>(
  products: (T & RawListColumns)[],
): WithParsedLists<T>[] {
  return products.map((product) => withParsedLists(product))
}
