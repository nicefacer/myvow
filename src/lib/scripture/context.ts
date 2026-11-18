/**
 * Whose scripture a turn is being checked against.
 *
 * Two values travel together everywhere scripture is scanned, judged or
 * quoted: which canon decides what counts as a book, and which translation
 * decides what the words are. They travel together because using one without
 * the other is always a bug -- resolving a citation in the Catholic canon and
 * then checking its wording against a Protestant corpus would accept Sirach as
 * a book and then be unable to quote a line of it.
 *
 * Threaded through calls rather than read from a module-level setting. The
 * scripture modules are pure by design and an ambient "current canon" would
 * make them depend on request order, which is the kind of bug that appears
 * only under load and only for the member whose turn arrived second.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { type CanonId } from '@/lib/scripture/books'
import { PLATFORM_CANON } from '@/lib/scripture/citations'
import { PLATFORM_FALLBACK_TRANSLATION } from '@/lib/scripture/corpus'

export interface ScriptureContext {
  /** Which books exist. */
  canon: CanonId
  /** Which edition's wording a quotation is judged against. */
  translation: string
}

/**
 * What a surface with no owner uses: the platform's own canon and text.
 *
 * The marketing pages, the public blog, and any call that genuinely has no
 * member behind it. Not a default for the answer path -- that resolves the
 * owner's own context, and a turn that fell back to this silently would be
 * answering one tradition out of another's Bible.
 */
export const PLATFORM_SCRIPTURE_CONTEXT: ScriptureContext = {
  canon: PLATFORM_CANON,
  translation: PLATFORM_FALLBACK_TRANSLATION,
}
