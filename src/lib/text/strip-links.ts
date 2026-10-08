/**
 * Silently remove external links from free text (e.g. testimonials).
 * The URL is deleted entirely, with no placeholder marker.
 *
 * Order matters: scheme URLs first, then www.*, then bare domains that end in
 * a conservative TLD allow-list. The allow-list is what keeps ordinary prose
 * safe: "3.5" and "e.g." are not links because ".5" and ".g" are not TLDs.
 *
 * A URL runs to the next whitespace, except that trailing sentence punctuation
 * (. , ; : ! ? ' ") immediately before whitespace/end is left in place, so
 * "see www.spam.io/deal!!" becomes "see !!".
 */

// Lazy tail: stop where only trailing punctuation remains before whitespace/end.
const TAIL = String.raw`\S*?(?=[.,;:!?'"]*(?:\s|$))`

// scheme URLs
const SCHEME_URL = new RegExp(String.raw`\b(?:https?|mailto|javascript|data):${TAIL}`, 'gi')

// www.<anything>
const WWW_URL = new RegExp(String.raw`\bwww\.${TAIL}`, 'gi')

// bare host(.sub)*.tld with an optional 2-letter country suffix (co.uk) and /path
const BARE_DOMAIN = new RegExp(
  String.raw`\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|co|app|gov|edu|info|me|us|online|dev)\b(?:\.[a-z]{2}\b)?(?:\/${TAIL})?`,
  'gi',
)

export function stripLinks(text: string): string {
  return text
    .replace(SCHEME_URL, '')
    .replace(WWW_URL, '')
    .replace(BARE_DOMAIN, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
