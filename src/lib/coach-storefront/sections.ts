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
import type { $Enums } from '@prisma/client'

export type CoachStorefrontSectionKind =
  | 'BANNER'
  | 'IDENTITY'
  | 'ABOUT'
  | 'SERVICES'
  | 'SESSIONS'
  | 'COURSES'
  | 'CREDENTIALS'
  | 'WORK'
  | 'TESTIMONIALS'
  | 'FAQ'
  | 'CONTACT_CTA'

/**
 * The canonical order, which is also the fallback for a profile with no
 * section rows -- it reproduces what CoachProfileView renders today, so an
 * existing published profile looks identical after the refactor.
 */
export const SECTION_KINDS = [
  'BANNER',
  'IDENTITY',
  'ABOUT',
  'SERVICES',
  'SESSIONS',
  'COURSES',
  'CREDENTIALS',
  // Current and completed work. Placed after CREDENTIALS so a storefront
  // reads in the order a buyer evaluates one: who she is, what she offers,
  // what she is qualified to do, what she is actually doing, then what
  // clients said about it.
  //
  // Inserting here also inserts into the no-rows FALLBACK, so every existing
  // storefront gains a WORK slot. That is safe only because the section
  // renders null when there is no work to show -- the same contract the other
  // empty-able sections keep.
  'WORK',
  'TESTIMONIALS',
  'FAQ',
  'CONTACT_CTA',
] as const satisfies readonly $Enums.CoachStorefrontSectionKind[]

/**
 * Sections a coach may reorder but not hide. A storefront with no name and no
 * picture is not a storefront, and a page that cannot convert is not a
 * customisation anyone wanted. CONTACT_CTA is on the list for the same reason:
 * it is now the enquiry chatbox, the only way a visitor can reach her, so a
 * storefront that hides it has no path to an enquiry at all. (It was hideable
 * while it was an inert text block; a hidden row stored back then now renders.)
 */
export const ALWAYS_VISIBLE: readonly CoachStorefrontSectionKind[] = [
  'BANNER',
  'IDENTITY',
  'CONTACT_CTA',
]

/**
 * The storefront themes a coach may pick from.
 *
 * One spelling, checked against the Prisma enum. The API schema, the store
 * patch and the editor's picker all derive their union from here, so the
 * union cannot be widened in one of them alone -- which is how a theme the
 * coach can save but no renderer knows gets in.
 */
export const STOREFRONT_THEMES = [
  'PLUM',
  'LEAF',
  'ROSE',
  'SLATE',
] as const satisfies readonly $Enums.CoachStorefrontTheme[]

export type CoachStorefrontTheme = (typeof STOREFRONT_THEMES)[number]

export interface SectionSettings {
  heading: string | null
  body: string | null
}

export const HEADING_MAX = 120
export const BODY_MAX = 4000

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
