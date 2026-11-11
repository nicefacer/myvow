import { redirect } from 'next/navigation'

/**
 * Retired. The index of our policies is now section 19 of the Terms &
 * Conditions, and the mailbox table is section 20.
 *
 * Kept as a redirect for the reason given in site-terms/page.tsx: the address
 * was published in the footer on all three hosts. Temporary rather than
 * permanent while the document structure is still settling.
 */
export default function RetiredLegalHubPage() {
  redirect('/terms#directory')
}
