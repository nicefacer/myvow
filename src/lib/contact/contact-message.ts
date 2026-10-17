/**
 * Messages from the public /contact form.
 *
 * The page's form had no action and no handler: `handleSubmit` called
 * `preventDefault()`, set a flag, and rendered "Message Sent!". A visitor
 * asking for counseling typed it out, pressed the button, was thanked, and was
 * never contacted, because nothing had left the browser. This module is what
 * the form reaches now, through POST /api/contact.
 *
 * What the form accepts and what a sender is told at collection live in
 * contact-message-schema.ts, which the client form also imports; they are
 * re-exported here so the route has one import. This half stores a message and
 * enforces how much one address may send.
 *
 * Nobody is emailed. There is no configured staff-notification mechanism for
 * this form in the codebase -- the one existing inquiry mailer
 * (src/app/api/chatrestore/contact) depends on MYVOW_CONTACT_TO, which is
 * blank in .env.example, and reports success while only writing to a log.
 * Messages are read by platform admins at /admin/contact-messages. The privacy
 * notice says exactly that much and no more.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { ContactMessageInput } from '@/lib/contact/contact-message-schema'
import { notifyAdmins } from '@/lib/notifications/emit'

export {
  contactMessageSchema,
  CONTACT_PRIVACY_NOTICE,
  CONTACT_PRIVACY_NOTICE_VERSION,
  CONTACT_SUBJECTS,
  CONTACT_NOT_MONITORED,
  MAX_MESSAGE_LENGTH,
  type ContactMessageInput,
  type ContactSubject,
} from '@/lib/contact/contact-message-schema'

/**
 * Messages one address may send in DURABLE_WINDOW_MS. Durable because the
 * in-memory limiter in src/lib/rate-limit.ts is per process: behind more than
 * one instance, or after a restart, it forgets. This one reads the table.
 *
 * Five rather than the briefing form's three. A lead form is sent once; a
 * contact form is where someone follows up, corrects a typo in their address,
 * or writes again because the first message went unanswered. Refusing that
 * person is a worse failure than storing five rows.
 */
export const DURABLE_LIMIT_PER_EMAIL = 5
export const DURABLE_WINDOW_MS = 24 * 60 * 60 * 1000

export type RecordResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'rate_limited' }

/**
 * Stores a validated message, unless this address has already sent the durable
 * limit within the window.
 *
 * The count and the insert are not one atomic step, so two simultaneous
 * requests at the limit can both land. That is acceptable here: the cost is
 * one extra row, and the per-IP limiter in the route bounds how often it can
 * happen.
 */
export async function recordContactMessage(
  input: ContactMessageInput,
  now: Date = new Date()
): Promise<RecordResult> {
  const recent = await prisma.contactMessage.count({
    where: {
      email: input.email,
      createdAt: { gt: new Date(now.getTime() - DURABLE_WINDOW_MS) },
    },
  })
  if (recent >= DURABLE_LIMIT_PER_EMAIL) return { ok: false, reason: 'rate_limited' }

  const row = await prisma.contactMessage.create({
    data: {
      name: input.name,
      email: input.email,
      subject: input.subject,
      message: input.message,
      privacyNoticeVersion: input.privacyNoticeVersion,
    },
    select: { id: true },
  })
  // Slice 25b: nothing else surfaces these (see the admin nav note), so the
  // admins are told. Sender details and the message stay out of the notice.
  await notifyAdmins({
    severity: 'ACTION',
    title: 'New contact message',
    message: 'A message arrived through the contact form.',
    link: '/admin/contact-messages',
  })
  return { ok: true, id: row.id }
}
