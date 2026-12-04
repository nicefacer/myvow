import { ReactNode } from 'react'
import { requireAdminPage } from '@/lib/admin-pages/access'

/**
 * The server-side guard for this path, held in a layout like the other
 * grant-enforced pages rather than in the page itself.
 *
 * Middleware admits every STAFF member here whether or not they hold the grant
 * -- it filters by role and cannot read the database -- so this is what checks
 * the grant is theirs. It covers anything added beneath the path too, which is
 * the set middleware admits and the set adminPageForPath matches, so a detail
 * route added later is guarded without anyone remembering to guard it.
 */
export default async function KnowledgeReviewLayout({ children }: { children: ReactNode }) {
  await requireAdminPage('knowledge-submissions')
  return <>{children}</>
}
