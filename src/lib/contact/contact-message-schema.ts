/**
 * What the public /contact form accepts, and what it tells a visitor at the
 * point of collection.
 *
 * Kept free of server imports so the client form renders the same notice and
 * sends the same version the route validates and stores. The database half is
 * src/lib/contact/contact-message.ts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { z } from 'zod'

/**
 * Bump when CONTACT_PRIVACY_NOTICE changes in substance. Each stored message
 * records the version its sender saw, so what they were told is on record.
 */
export const CONTACT_PRIVACY_NOTICE_VERSION = '2026-09-19.contact.v1'

/**
 * Shown beside the form, before the button. Rendered verbatim.
 *
 * `access` says who reads a message and that no automated reply is sent. The
 * page it sits on used to claim "We'll get back to you within 24-48 hours"
 * while discarding the message entirely; nothing here promises a response time
 * nobody is rostered to meet.
 */
export const CONTACT_PRIVACY_NOTICE = {
  collected:
    'We collect the name, email address, subject and message you enter here, and the date you sent them.',
  purpose:
    'We use them only to read your message and reply to it. We do not add you to a mailing list, and we do not sell your information.',
  access:
    'Your message is stored in the MyVow database and read by MyVow platform administrators. No automatic confirmation email is sent.',
  policyHref: '/privacy',
} as const

/**
 * The subjects the form offers.
 *
 * The value is what is stored and what the route validates; the label is what
 * a visitor reads. Both live here so the two cannot drift, and so a select
 * rendered from a stale bundle cannot post a subject the route rejects without
 * the mismatch being visible in one file.
 */
export const CONTACT_SUBJECTS = [
  { value: 'general', label: 'General inquiry' },
  { value: 'counseling', label: 'Counseling request' },
  { value: 'volunteer', label: 'Volunteer inquiry' },
  { value: 'partnership', label: 'Partnership or sponsorship' },
  { value: 'prayer', label: 'Prayer request' },
  { value: 'press', label: 'Press or media' },
  { value: 'privacy', label: 'Privacy or data request' },
  { value: 'other', label: 'Something else' },
] as const

export type ContactSubject = (typeof CONTACT_SUBJECTS)[number]['value']

const SUBJECT_VALUES = CONTACT_SUBJECTS.map((s) => s.value) as [ContactSubject, ...ContactSubject[]]

/** Matched by the VarChar length on ContactMessage.message's neighbours. */
export const MAX_MESSAGE_LENGTH = 4000

/** Trimmed text; an all-whitespace value is treated as missing. */
const text = (max: number) => z.string().trim().min(1).max(max)

export const contactMessageSchema = z.object({
  name: text(120),
  email: z.string().trim().toLowerCase().email().max(254),
  subject: z.enum(SUBJECT_VALUES),
  message: text(MAX_MESSAGE_LENGTH),
  // The client echoes the notice version it rendered. A mismatch means the
  // page is stale and the sender may have read different words than we would
  // record, so the route refuses rather than storing a wrong version.
  privacyNoticeVersion: z.literal(CONTACT_PRIVACY_NOTICE_VERSION),
})

export type ContactMessageInput = z.infer<typeof contactMessageSchema>

/**
 * What a visitor is told before they type anything.
 *
 * Two of the subjects on offer -- a counseling request and a prayer request --
 * invite someone to describe a marriage in trouble, and nobody watches this
 * inbox out of hours. Saying so is not boilerplate: a person in danger who
 * believes this form reaches someone tonight is worse off than one who is told
 * plainly to call. The numbers themselves come from CRISIS_HOTLINES in
 * src/lib/crisis-lock.ts, so there is one list of them in the product.
 */
export const CONTACT_NOT_MONITORED =
  'This form is not monitored around the clock and is not an emergency service. If you or someone else is in danger, do not wait for a reply -- use one of these instead.'
