import Link from 'next/link'
import { format } from 'date-fns'
import { requireUser } from '@/lib/session'
import { reviewQueue } from '@/lib/course-builder/publishing'
import { formatCurrency } from '@/lib/utils'
import { TableScroll } from '@/components/ui/table-scroll'

export const metadata = { title: 'Course Reviews | MyVow Admin' }
export const dynamic = 'force-dynamic'

/** Coach courses waiting for a reviewer, oldest first, with their AI validation status. */
export default async function CourseReviewsPage() {
  const user = await requireUser('/auth/d/login')
  const courses = await reviewQueue({ userId: user.id, role: user.role })
  return (
    <div className="p-6 space-y-4">
      <div>
        <h1 className="font-serif text-2xl">Course reviews</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          Coach courses submitted for publication. Each submission runs the AI reviewer (reading level, scripture references, tone, safety,
          accuracy, consistency). Its findings are advice; you decide. Approving publishes a new release and moves every enrolled student to it.
        </p>
      </div>
      {courses.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Nothing is waiting for review.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <TableScroll label="Table"><table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Course</th>
                <th className="px-4 py-3">Coach</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Submitted</th>
                <th className="px-4 py-3">AI validation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {courses.map((c) => {
                const job = c.aiJobs[0]
                const issues = (job?.result as { issues?: { severity: string }[] } | null)?.issues ?? []
                const high = issues.filter((i) => i.severity === 'HIGH').length
                return (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <Link href={`/admin/course-reviews/${c.id}`} className="font-semibold text-mv-plum hover:underline">
                        {c.title}
                      </Link>
                      {c.liveReleaseId && <span className="ml-2 text-xs text-slate-500">(update to a live course)</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{c.owner.displayName ?? 'Coach'}</td>
                    <td className="px-4 py-3 text-slate-700">{c.priceCents === 0 ? 'Free' : formatCurrency(c.priceCents / 100, c.currency)}</td>
                    <td className="px-4 py-3 text-slate-700">{c.submittedAt ? format(c.submittedAt, 'd MMM yyyy HH:mm') : '--'}</td>
                    <td className="px-4 py-3">
                      {!job ? (
                        <span className="text-slate-500">Not run</span>
                      ) : job.status === 'SUCCEEDED' ? (
                        <span className={high > 0 ? 'font-semibold text-red-700' : 'text-emerald-700'}>
                          {issues.length} finding{issues.length === 1 ? '' : 's'}
                          {high > 0 ? `, ${high} high` : ''}
                        </span>
                      ) : (
                        <span className="text-slate-500">{job.status.toLowerCase()}</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table></TableScroll>
        </div>
      )}
    </div>
  )
}
