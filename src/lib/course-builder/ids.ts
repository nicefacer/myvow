/**
 * Random ids that work the same in the browser and on the server (Web Crypto
 * is global in both), so the builder UI can mint ids for new questions, cards
 * and prompts without a round trip.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'

function randomString(length: number, alphabet: string): string {
  const bytes = new Uint8Array(length)
  globalThis.crypto.getRandomValues(bytes)
  let out = ''
  // 64-symbol alphabet: every byte maps without modulo bias.
  for (const b of bytes) out += alphabet[b & 63]
  return out
}

/** An id for an item inside an activity body. Matches the schemas' itemId pattern. */
export function itemId(): string {
  return randomString(10, ALPHABET)
}

/** Lowercase hex, for slug suffixes. */
export function hexSuffix(bytes = 4): string {
  const buf = new Uint8Array(bytes)
  globalThis.crypto.getRandomValues(buf)
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}
