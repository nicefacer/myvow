import { ReactNode } from 'react'
import { requireAdminPage } from '@/lib/admin-pages/access'

/**
 * The server-side guard for this path, held in a layout like the other
 * grant-enforced pages.
 *
 * Middleware admits every STAFF member here whether or not they hold the
 * grant -- it filters by role and cannot read the database -- so this is what
 * checks the grant is theirs. It matters more on this page than on most: the
 * queue shows the words members typed to a counselling assistant, which they
 * consented to a leader of their own library reading and to nobody else.
 */
export default async function KnowledgeEvalLayout({ children }: { children: ReactNode }) {
  await requireAdminPage('knowledge-eval')
  return <>{children}</>
}
