import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { prisma } from '@/lib/prisma'
import { CourseBuilderError, getCourseTree } from '@/lib/course-builder/repository'
import { isCourseModerator } from '@/lib/course-builder/access'
import type { ReviewIssue } from '@/lib/course-builder/ai-schemas'
import { CoursePlayer } from '@/components/course-builder/CoursePlayer'
import { ReviewDecision } from '@/components/course-builder/admin/ReviewDecision'
import type { BuilderCourse } from '@/components/course-builder/types'
import { formatCurrency } from '@/lib/utils'

export const metadata = { title: 'Review Course | MyVow Admin' }
export const dynamic = 'force-dynamic'

const SEVERITY_STYLE: Record<string, string> = {
  HIGH: 'border-red-200 bg-red-50 text-red-800',
  MEDIUM: 'border-amber-200 bg-amber-50 text-amber-900',
  LOW: 'border-slate-200 bg-slate-50 text-slate-700',
}

export default async function ReviewCoursePage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const user = await requireUser('/auth/d/login')
  const actor = { userId: user.id, role: user.role }
  if (!isCourseModerator(actor.role)) notFound()
  let course
  try {
    course = await getCourseTree(actor, courseId)
  } catch (err) {
    if (err instanceof CourseBuilderError && err.status === 404) notFound()
    throw err
  }
  const job = await prisma.coachCourseAiJob.findFirst({
    where: { courseId, kind: 'REVIEW' },
    orderBy: { createdAt: 'desc' },
    select: { status: true, result: true, finishedAt: true, progress: true, total: true },
  })
  const issues: ReviewIssue[] = job?.status === 'SUCCEEDED' ? (((job.result as { issues?: ReviewIssue[] } | null)?.issues) ?? []) : []
  const order: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 }
  issues.sort((a, b) => order[a.severity] - order[b.severity])
  const activityTitle = new Map(course.sections.flatMap((s) => s.lessons.flatMap((l) => l.activities.map((a) => [a.id, `${l.title} / ${a.title}`] as const))))

  return (
    <div className="p-6 space-y-6">
      <div>
        <Link href="/admin/course-reviews" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-mv-plum">
          <ArrowLeft className="w-4 h-4" /> Course reviews
        </Link>
        <h1 className="mt-1 font-serif text-2xl">{course.title}</h1>
        <p className="text-sm text-slate-600">
          {course.priceCents === 0 ? 'Free' : formatCurrency(course.priceCents / 100, course.currency)} - {course.visibility.toLowerCase()} - status {course.status.toLowerCase().replace('_', ' ')}
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="min-w-0">
          <CoursePlayer course={JSON.parse(JSON.stringify(course)) as BuilderCourse} audience="author" />
        </div>
        <aside className="space-y-4">
          {course.status === 'IN_REVIEW' ? (
            <ReviewDecision courseId={course.id} highFindings={issues.filter((i) => i.severity === 'HIGH').length} />
          ) : (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">This course is not waiting for review.</p>
          )}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold text-slate-900">AI validation</h2>
            {!job && <p className="mt-2 text-sm text-slate-500">Not run for this course.</p>}
            {job && job.status !== 'SUCCEEDED' && (
              <p className="mt-2 text-sm text-slate-500">
                {job.status === 'FAILED' ? 'The AI review did not finish.' : `Running: ${job.progress} of ${job.total} activities checked.`}
              </p>
            )}
            {job?.status === 'SUCCEEDED' && issues.length === 0 && <p className="mt-2 text-sm text-emerald-700">No findings.</p>}
            <ul className="mt-3 space-y-2">
              {issues.map((i, n) => (
                <li key={n} className={`rounded-lg border px-3 py-2 text-sm ${SEVERITY_STYLE[i.severity]}`}>
                  <p className="text-xs font-semibold uppercase tracking-wide">
                    {i.severity} - {i.category.replace('_', ' ').toLowerCase()}
                  </p>
                  {i.activityId && <p className="text-xs opacity-80">{activityTitle.get(i.activityId) ?? ''}</p>}
                  <p className="mt-1">{i.problem}</p>
                  {i.excerpt && <p className="mt-1 text-xs italic opacity-80">&ldquo;{i.excerpt}&rdquo;</p>}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  )
}
