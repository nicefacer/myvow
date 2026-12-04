/**
 * What the contributor registration form accepts, and what it tells the person
 * at the point of collection.
 *
 * Kept free of server imports, like src/lib/church/briefing-request-schema.ts,
 * so the client form renders the same notice and sends the same version the
 * route validates and stores. The database half is
 * src/lib/knowledge/contributor.ts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { z } from 'zod'

/**
 * Bump when CONTRIBUTOR_PRIVACY_NOTICE changes in substance. Each stored
 * contributor records the version they were shown, so what they were told is
 * on record after the wording changes.
 */
export const CONTRIBUTOR_PRIVACY_NOTICE_VERSION = '2026-11-14.knowledge-contributor.v1'

/** Shown beside the form, before the button. Rendered verbatim. */
export const CONTRIBUTOR_PRIVACY_NOTICE = {
  collected:
    'We collect the name of your congregation, school, library or ministry, a contact email address, your location, the description of your holdings you enter here, and the name of the person registering.',
  purpose:
    'We use them to verify who you are, to reply to you about your contributions, and to credit your material. We do not add you to a mailing list and we do not sell your information.',
  access:
    'Your registration is read by MyVow platform administrators. Your organisation name and the credit line you choose are shown publicly wherever your material is used; your contact email address is not.',
  separate:
    'Registering does not contribute anything. You upload each item separately, and each one needs its own permission grant that you fill in.',
  policyHref: '/privacy',
} as const

/** Trimmed text; an all-whitespace value is treated as missing. */
const text = (max: number) => z.string().trim().min(1).max(max)
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined))

export const CONTRIBUTOR_KINDS = [
  'CONGREGATION',
  'UNIVERSITY',
  'PUBLICATION',
  'LECTURESHIP',
  'LIBRARY',
  'PREACHER',
  'PERSONAL_ARCHIVE',
  'PARACHURCH',
  'OTHER',
] as const

/**
 * What each kind is, in the words the person registering would use about
 * themselves. The portal shows these; they are also the acquisition
 * programme's source categories, which is why they are one list and not two.
 */
export const CONTRIBUTOR_KIND_COPY: Readonly<
  Record<(typeof CONTRIBUTOR_KINDS)[number], { label: string; detail: string }>
> = {
  CONGREGATION: {
    label: 'A congregation',
    detail: 'A local church contributing its own preaching and class material.',
  },
  UNIVERSITY: {
    label: 'A university or preaching school',
    detail: 'A college, school of preaching, or a department within one.',
  },
  PUBLICATION: {
    label: 'A publication',
    detail: 'A paper, magazine or journal contributing its archive.',
  },
  LECTURESHIP: {
    label: 'A lectureship',
    detail: 'An annual lectureship or preaching event contributing its lectures.',
  },
  LIBRARY: {
    label: 'A library or archive',
    detail: 'A library, special collection or historical society.',
  },
  PREACHER: {
    label: 'An individual preacher or teacher',
    detail: 'Contributing your own sermons, classes or writing.',
  },
  PERSONAL_ARCHIVE: {
    label: 'A personal or family archive',
    detail:
      "Material kept by a family, often of a preacher who has died. You will be asked how you are entitled to grant permission.",
  },
  PARACHURCH: {
    label: 'A ministry or non-profit',
    detail: 'A mission, benevolence work, camp or other ministry.',
  },
  OTHER: { label: 'Something else', detail: 'Tell us about it in the holdings description.' },
}

/** Matched by a CHECK constraint in the migration. */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/

/**
 * A URL segment from a display name.
 *
 * Deterministic and lossy on purpose: two congregations called "Central" in
 * different towns collide, and the unique index on (denominationId, slug) is
 * what catches that, at which point the caller appends a discriminator. A
 * clever uniquifier here would hide the collision instead of surfacing it.
 */
export function slugify(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/g, '')
  return slug
}

export const contributorRegistrationSchema = z.object({
  /** The denomination's slug, from the page the form was rendered on. */
  denominationSlug: text(80),
  kind: z.enum(CONTRIBUTOR_KINDS),
  displayName: text(200),
  legalName: optionalText(200),
  contactEmail: z.string().trim().toLowerCase().email().max(254),
  website: z.union([z.string().trim().url().max(300), z.literal('')]).optional().transform((v) => (v ? v : undefined)),
  city: optionalText(120),
  region: optionalText(120),
  /** ISO-3166 alpha-2, as elsewhere in this schema. */
  country: z
    .string()
    .trim()
    .toUpperCase()
    .length(2)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v : undefined)),
  holdingsDescription: optionalText(2000),
  /** How they want to be credited. Optional: a default is suggested per item. */
  defaultAttributionText: optionalText(300),
  /** An invitation token from the acquisition programme, when they have one. */
  inviteToken: optionalText(64),
  /**
   * The client echoes the notice version it rendered. A mismatch means the
   * page is stale and the person may have read different words than we would
   * record, so the route refuses rather than storing a wrong version.
   */
  privacyNoticeVersion: z.literal(CONTRIBUTOR_PRIVACY_NOTICE_VERSION),
})

export type ContributorRegistrationInput = z.infer<typeof contributorRegistrationSchema>
