import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Users } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { courseStudents } from '@/lib/course-builder/learning'
import { CourseBuilderError } from '@/lib/course-builder/repository'
import { parseSnapshot, findActivity } from '@/lib/course-builder/releases'
import { prisma } from '@/lib/prisma'
import { formatCurrency } from '@/lib/utils'
import { format } from 'date-fns'
import { TableScroll } from '@/components/ui/table-scroll'

export const metadata = { title: 'Course Students | MyVow' }

export const dynamic = 'force-dynamic'

/**
 * A coach's students on one course: progress, last activity, assignment
 * submissions (the only written work students share with their coach) and
 * the course's sales.
 */
export default async function CourseStudentsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const user = await requireUser('/auth/o/login')
  let data
  try {
    data = await courseStudents({ userId: user.id, role: user.role }, courseId)
  } catch (err) {
    if (err instanceof CourseBuilderError && err.status === 404) notFound()
    throw err
  }
  const course = await prisma.coachCourse.findUnique({ where: { id: courseId }, select: { liveRelease: { select: { snapshot: true } } } })
  let snapshot = null
  try {
    snapshot = course?.liveRelease ? parseSnapshot(course.liveRelease.snapshot) : null
  } catch {
    snapshot = null
  }
  const titleOf = (activityId: string) => (snapshot && findActivity(snapshot, activityId)?.title) || 'Assignment'

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/coach/provider-dashboard/courses/${courseId}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-mv-plum">
          <ArrowLeft className="w-4 h-4" /> Back to the builder
        </Link>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{data.title}: students</h1>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-2xl font-bold text-slate-900">{data.students.filter((s) => s.status === 'ACTIVE').length}</p>
          <p className="text-xs text-slate-500">Enrolled students</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-2xl font-bold text-slate-900">{data.students.filter((s) => s.completedAt).length}</p>
          <p className="text-xs text-slate-500">Completed the course</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          {data.revenue.length === 0 ? (
            <p className="text-2xl font-bold text-slate-900">--</p>
          ) : (
            data.revenue.map((r) => (
              <p key={`${r.status}-${r.currency}`} className="text-sm text-slate-700">
                <span className="font-bold">{r.sales}</span> {r.status === 'TRANSFERRED' ? 'added to your wallet' : 'awaiting settlement'}: {formatCurrency(r.grossCents / 100, r.currency)} gross
                {r.coachPayoutCents != null && r.status === 'TRANSFERRED' ? `, ${formatCurrency(r.coachPayoutCents / 100, r.currency)} to you` : ''}
              </p>
            ))
          )}
          <p className="text-xs text-slate-500 mt-1">Sales. Your share is added to your wallet, less the platform fee and card processing, and can be withdrawn after the clearing period.</p>
        </div>
      </section>

      {data.students.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <Users className="w-10 h-10 text-slate-300 mx-auto mb-4" />
          <p className="text-sm text-slate-500">No students yet.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <TableScroll label="Table"><table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3 hidden sm:table-cell">Enrolled</th>
                <th className="px-4 py-3 hidden md:table-cell">Last active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.students.map((s) => (
                <tr key={s.enrollmentId} className="align-top">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{s.name}</p>
                    {s.status === 'REFUNDED' && <p className="text-xs text-slate-500">Refunded</p>}
                    {s.assignments.length > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-semibold text-mv-plum">{s.assignments.length} assignment submission{s.assignments.length === 1 ? '' : 's'}</summary>
                        <ul className="mt-2 space-y-2">
                          {s.assignments.map((a) => (
                            <li key={a.activityId} className="rounded-lg bg-slate-50 p-3">
                              <p className="text-xs font-semibold text-slate-600">
                                {titleOf(a.activityId)} -- {format(a.submittedAt, 'd MMM yyyy')}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap text-slate-800">
                                {typeof (a.answers as { submission?: unknown } | null)?.submission === 'string' ? (a.answers as { submission: string }).submission : 'This submission could not be opened.'}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full bg-mv-leaf" style={{ width: `${s.progressPct}%` }} />
                      </div>
                      <span className="text-xs text-slate-600">{s.completedAt ? 'Completed' : `${s.progressPct}%`}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 hidden sm:table-cell text-slate-600">{s.enrolledAt ? format(s.enrolledAt, 'd MMM yyyy') : '--'}</td>
                  <td className="px-4 py-3 hidden md:table-cell text-slate-600">{s.lastActivityAt ? format(s.lastActivityAt, 'd MMM yyyy') : '--'}</td>
                </tr>
              ))}
            </tbody>
          </table></TableScroll>
        </div>
      )}
    </div>
  )
}
