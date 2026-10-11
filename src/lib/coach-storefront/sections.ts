/**
 * The storefront's section palette.
 *
 * Pure and database-free, so every rule -- the fallback order, which sections
 * a coach may not hide, and how an unrecognized settings blob degrades -- is
 * unit-testable without Postgres.
 *
 * `settings` is a Json column a coach writes into. It is parsed through
 * parseSettings on EVERY read: a blob with an unknown key, a wrong type, or
 * left behind by an older version of a section must render the default rather
 * than break a public page.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type CoachStorefrontSectionKind =
  | 'BANNER'
  | 'IDENTITY'
  | 'ABOUT'
  | 'SERVICES'
  | 'SESSIONS'
  | 'COURSES'
  | 'CREDENTIALS'
  | 'TESTIMONIALS'
  | 'FAQ'
  | 'CONTACT_CTA'

/**
 * The canonical order, which is also the fallback for a profile with no
 * section rows -- it reproduces what CoachProfileView renders today, so an
 * existing published profile looks identical after the refactor.
 */
export const SECTION_KINDS: readonly CoachStorefrontSectionKind[] = [
  'BANNER',
  'IDENTITY',
  'ABOUT',
  'SERVICES',
  'SESSIONS',
  'COURSES',
  'CREDENTIALS',
  'TESTIMONIALS',
  'FAQ',
  'CONTACT_CTA',
]

/**
 * Sections a coach may reorder but not hide. A storefront with no name and no
 * picture is not a storefront, and a page that cannot convert is not a
 * customisation anyone wanted.
 */
export const ALWAYS_VISIBLE: readonly CoachStorefrontSectionKind[] = ['BANNER', 'IDENTITY']

export interface SectionSettings {
  heading: string | null
  body: string | null
}

const HEADING_MAX = 120
const BODY_MAX = 4000

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, max)
}

/**
 * A section's coach-authored overrides. Never throws, for any input.
 *
 * `kind` is accepted now and unused: per-kind fields are expected (a
 * CONTACT_CTA prompt, a SESSIONS note), and threading the parameter from the
 * start means adding one does not change every call site.
 */
export function parseSettings(
  kind: CoachStorefrontSectionKind,
  raw: unknown
): SectionSettings {
  void kind
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { heading: null, body: null }
  }
  const obj = raw as Record<string, unknown>
  return {
    heading: text(obj.heading, HEADING_MAX),
    body: text(obj.body, BODY_MAX),
  }
}
