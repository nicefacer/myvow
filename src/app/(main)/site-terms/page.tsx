import { redirect } from 'next/navigation'

/**
 * Retired. The website terms are now section 18 of the Terms & Conditions.
 *
 * The route is kept rather than deleted because this address was published --
 * it shipped in the footer on all three hosts, and it is in the middleware's
 * SHARED_PATHS so that it resolves on the product subdomains too. A published
 * legal URL that 404s is worse than one that redirects: somebody may have
 * bookmarked it, quoted it, or linked it from an email.
 *
 * A temporary redirect, not a permanent one. These documents are still being
 * reshaped, and a 308 would be cached by browsers in a way that is painful to
 * undo if /site-terms comes back. When the structure settles this should become
 * `permanentRedirect`.
 */
export default function RetiredSiteTermsPage() {
  redirect('/terms#website')
}
