import { permanentRedirect } from 'next/navigation'
import { chatrestoreSiteHref } from '@/lib/site-urls'

/**
 * The ChatRestore landing page moved to chatrestore.<host>/app (see
 * src/app/ai/(site)/get-started). The main-site address forwards there so old
 * links, and the post-consent redirects that still name /chatrestore, land on it.
 */
export default function ChatRestoreMovedPage() {
  permanentRedirect(chatrestoreSiteHref('/app'))
}
