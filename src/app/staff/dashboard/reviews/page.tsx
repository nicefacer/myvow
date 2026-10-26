import { redirect } from 'next/navigation'

/**
 * The queue's old staff-tree address, which forwards to /admin/chatrestore-cases.
 *
 * The queue was moved here because src/middleware.ts gated the whole /admin
 * tree on ADMIN and SUPER_ADMIN while every endpoint the queue drives gates on
 * STAFF_ROLES, which includes STAFF -- so the surface built for a pastor was
 * behind a door a pastor cannot open, and the staff dashboard's own "Cases
 * awaiting review" tile sent a staff member to /unauthorized. Moving it into
 * the staff tree worked around that gate. It is back under /admin now that the
 * gate itself has been fixed: a registry of named pages is admitted to the
 * roles that work them, and the queue is one of them.
 *
 * This is a redirect rather than a second copy of the table. Two pages
 * rendering the same queue differently is how a reviewer and a supervisor come
 * to disagree about what is outstanding, and this address is the one that was
 * bookmarked, shared and linked while the queue lived here: breaking it would
 * send people to a 404 instead of to the queue.
 *
 * Temporary (307) and not permanent on purpose: a 308 is cached by browsers
 * indefinitely, which would make the address impossible to reuse if the queue
 * ever moves again.
 */
export default async function StaffReviewsRedirect({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>
}) {
  // The status filter is carried across so a bookmarked or shared link to one
  // view of the queue still lands on that view.
  const status = (await searchParams).status
  const carried = typeof status === 'string' ? `?status=${encodeURIComponent(status)}` : ''
  redirect(`/admin/chatrestore-cases${carried}`)
}
