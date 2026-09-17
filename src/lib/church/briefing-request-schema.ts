/**
 * What the /church briefing form accepts and what it tells the person at the
 * point of collection.
 *
 * Kept free of server imports so the client form can render the same notice
 * and send the same version the route validates and stores. The database half
 * is src/lib/church/briefing-request.ts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { z } from 'zod'

/**
 * Bump when BRIEFING_PRIVACY_NOTICE changes in substance. Each stored request records
 * the version the person saw, so what they were told is on record.
 */
export const BRIEFING_PRIVACY_NOTICE_VERSION = '2026-09-17.church-briefing.v1'

/** Shown beside the form, before the button. Rendered verbatim. */
export const BRIEFING_PRIVACY_NOTICE = {
  collected:
    'We collect the name, email address, church name and weekly attendance you enter here, and the date you sent them.',
  purpose:
    'We use them only to reply to this request and to arrange a briefing with you. We do not add you to a mailing list, and we do not sell your information.',
  access:
    'Your request is stored in the MyVow database and read by MyVow platform administrators. No automatic confirmation email is sent.',
  policyHref: '/privacy',
} as const

/** Upper bound on attendance, matched by a CHECK constraint in the migration. */
export const MAX_WEEKLY_ATTENDANCE = 1_000_000

/** Trimmed text; an all-whitespace value is treated as missing. */
const text = (max: number) => z.string().trim().min(1).max(max)

export const briefingRequestSchema = z.object({
  leaderName: text(120),
  email: z.string().trim().toLowerCase().email().max(254),
  churchName: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined)),
  // The form posts a string from a number input; accept either, then require
  // a whole number in range.
  weeklyAttendance: z.coerce.number().int().min(1).max(MAX_WEEKLY_ATTENDANCE),
  // The client echoes the notice version it rendered. A mismatch means the
  // page is stale and the person may have read different words than we would
  // record, so the route refuses rather than storing a wrong version.
  privacyNoticeVersion: z.literal(BRIEFING_PRIVACY_NOTICE_VERSION),
})

export type BriefingRequestInput = z.infer<typeof briefingRequestSchema>
