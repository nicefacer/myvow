import { redirect } from 'next/navigation'

/**
 * The queue moved to /staff/dashboard/reviews, and this address forwards to it.
 *
 * The page that was here rendered the queue for ADMIN and SUPER_ADMIN only,
 * because src/middleware.ts gates the whole /admin tree on those two roles.
 * Every endpoint the queue drives gates on STAFF_ROLES instead, which includes
 * STAFF -- so the surface built for a pastor was behind a door a pastor cannot
 * open, and the staff dashboard's own "Cases awaiting review" tile sent a staff
 * member to /unauthorized.
 *
 * This is a redirect rather than a second copy of the table. Two pages
 * rendering the same queue differently is how a reviewer and a supervisor come
 * to disagree about what is outstanding, and the admin sidebar, the staff
 * dashboard and the provider dashboard all held links to this address: breaking
 * them would have sent people to a 404 instead of to the queue.
 *
 * Temporary (307) and not permanent on purpose: a 308 is cached by browsers
 * indefinitely, which would make the address impossible to reuse if the queue
 * ever moves again.
 */
export default async function ChatRestoreCasesRedirect({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>
}) {
  // The status filter is carried across so a bookmarked or shared link to one
  // view of the queue still lands on that view.
  const status = (await searchParams).status
  const carried = typeof status === 'string' ? `?status=${encodeURIComponent(status)}` : ''
  redirect(`/staff/dashboard/reviews${carried}`)
}
