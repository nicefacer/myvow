import { ReactNode } from 'react'
import { requireAdminPage } from '@/lib/admin-pages/access'

/**
 * The server-side guard for a page that is a client component and so cannot
 * call requireAdminPage itself. Middleware only admits a granted STAFF or
 * VOLUNTEER to this path; this is what checks that the grant is theirs.
 *
 * It is a layout rather than a wrapper around the page so that the page file is
 * untouched, and so that it covers everything beneath the path as well,
 * which is the set middleware admits. That includes
 * /admin/reports/newsletter-analytics, which middleware lets through on the
 * reports grant and which has no check of its own.
 */
export default async function ReportsLayout({ children }: { children: ReactNode }) {
  await requireAdminPage('reports')
  return <>{children}</>
}
