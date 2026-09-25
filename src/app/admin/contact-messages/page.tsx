import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { format } from 'date-fns'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { CONTACT_SUBJECTS } from '@/lib/contact/contact-message-schema'

export const metadata: Metadata = {
  title: 'Contact Messages | Admin',
  description: 'Messages sent from the public /contact page, newest first.',
}

export const dynamic = 'force-dynamic'

/** Same audience as the /admin tree in middleware; checked again here. */
const ALLOWED_ROLES: readonly string[] = ['ADMIN', 'SUPER_ADMIN']

/** Enough to work a queue; older messages are still in the table. */
const PAGE_SIZE = 200

/**
 * Stored value to the label the sender chose it by.
 *
 * Keyed by plain string, not by the subject union: the column is text, so a
 * row written by an older build can hold a value this build no longer offers.
 * Such a row falls back to showing its raw value rather than rendering blank.
 */
const SUBJECT_LABELS = new Map<string, string>(CONTACT_SUBJECTS.map((s) => [s.value, s.label]))

/**
 * Where a message from the public contact form is read.
 *
 * The form stores messages and emails nobody (see
 * src/lib/contact/contact-message.ts), so without this page a stored message
 * would be as invisible as the discarded ones it replaced -- which is the
 * failure this whole change exists to fix, reintroduced one layer down.
 *
 * Read-only: replying happens from the admin's own mailbox. The `handledAt`
 * column exists on the row and is shown, but nothing here sets it, so this
 * page cannot claim a message was answered when it was not.
 *
 * A message body can hold whatever someone chose to tell us about their
 * marriage, so it is shown in full rather than truncated -- an admin deciding
 * whether this is a crisis needs the whole thing -- and it is never put in a
 * URL, a log line or an export from here.
 */
export default async function ContactMessagesPage() {
  const user = await requireUser('/auth/d/login')
  if (!ALLOWED_ROLES.includes(user.role)) redirect('/unauthorized')

  const [messages, total] = await Promise.all([
    prisma.contactMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take: PAGE_SIZE,
      select: {
        id: true,
        name: true,
        email: true,
        subject: true,
        message: true,
        privacyNoticeVersion: true,
        handledAt: true,
        createdAt: true,
      },
    }),
    prisma.contactMessage.count(),
  ])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Contact Messages</h1>
        <p className="mt-1 text-slate-500">
          Sent from the public /contact page. No confirmation email is sent to the person, and
          nobody is notified automatically: reply from your own mailbox.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Messages</CardTitle>
          <CardDescription>
            {total === 0
              ? 'No messages yet.'
              : total > messages.length
                ? `Showing the newest ${messages.length} of ${total}.`
                : `${total} in total.`}{' '}
            Use these details only to read and reply to the message; that is what the person was
            told at collection. A message marked as a counseling or prayer request may describe
            someone in danger -- read it before deciding it can wait.
          </CardDescription>
        </CardHeader>
        {messages.length > 0 && (
          <CardContent className="space-y-4">
            {messages.map((m) => (
              <article key={m.id} className="rounded-lg border border-slate-200 p-4">
                <header className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {SUBJECT_LABELS.get(m.subject) ?? m.subject}
                  </span>
                  <span className="font-medium text-slate-900">{m.name}</span>
                  <a href={`mailto:${m.email}`} className="text-sm text-plum-800 underline">
                    {m.email}
                  </a>
                  <span className="ml-auto text-xs text-slate-500">
                    {format(m.createdAt, 'yyyy-MM-dd HH:mm')}
                  </span>
                </header>
                <p className="whitespace-pre-wrap text-sm text-slate-700">{m.message}</p>
                <footer className="mt-2 text-xs text-slate-500">
                  Notice shown: {m.privacyNoticeVersion}
                  {m.handledAt ? ` -- handled ${format(m.handledAt, 'yyyy-MM-dd HH:mm')}` : ''}
                </footer>
              </article>
            ))}
          </CardContent>
        )}
      </Card>
    </div>
  )
}
