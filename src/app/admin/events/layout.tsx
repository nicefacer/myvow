import { ReactNode } from 'react'
import { requireAdminPage } from '@/lib/admin-pages/access'

/**
 * The server-side guard for a page that is a client component and so cannot
 * call requireAdminPage itself. Middleware admits STAFF and VOLUNTEER to this path
 * whether or not they hold the grant: it cannot read the database, so it only
 * filters by role, and every member of those portals gets this far. This is
 * what checks that the grant is theirs.
 *
 * It is a layout rather than a wrapper around the page so that the page file is
 * untouched, and so that it covers everything beneath the path as well,
 * which is the set middleware admits.
 */
export default async function EventsLayout({ children }: { children: ReactNode }) {
  await requireAdminPage('events')
  return <>{children}</>
}
