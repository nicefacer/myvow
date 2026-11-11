import { mainSiteHref } from '@/lib/site-urls'

/**
 * The line that closes every ChatRestore conversation.
 *
 * The owner's wording (2026-11-06): small, but readable. 11px with a contrast
 * that still passes against both chat backgrounds, rather than the 9px grey
 * that disclaimers usually hide in -- a disclosure nobody can read discloses
 * nothing. The full clause it points to is section 4a of the Terms.
 *
 * Absolute link, because the workspace lives on the chatrestore host and the
 * Terms live on the main site.
 */
export const AI_DISCLOSURE_TEXT =
  'I am AI, and AI makes mistakes. Using me means you agree to this.'

export const AI_DISCLOSURE_TERMS_PATH = '/terms#ai-makes-mistakes'

export function AiDisclosureNote({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const colour = tone === 'dark' ? 'text-[#a3a3a3]' : 'text-slate-500'
  const link = tone === 'dark' ? 'hover:text-white' : 'hover:text-slate-800'
  return (
    <p className={`mt-1.5 text-center text-[11px] leading-snug ${colour}`} data-testid="ai-disclosure">
      {AI_DISCLOSURE_TEXT}{' '}
      <a href={mainSiteHref(AI_DISCLOSURE_TERMS_PATH)} className={`underline ${link}`} target="_blank" rel="noopener">
        Terms
      </a>
    </p>
  )
}
