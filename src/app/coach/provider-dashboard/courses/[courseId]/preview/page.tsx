import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Eye } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { CourseBuilderError, getCourseTree } from '@/lib/course-builder/repository'
import { CoursePlayer } from '@/components/course-builder/CoursePlayer'
import type { BuilderCourse } from '@/components/course-builder/types'

export const metadata = { title: 'Course Preview | MyVow' }

export const dynamic = 'force-dynamic'

/** The course as a student will experience it, with the author's facilitator notes visible. */
export default async function CoursePreviewPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const user = await requireUser('/auth/o/login')
  let course
  try {
    course = await getCourseTree({ userId: user.id, role: user.role }, courseId)
  } catch (err) {
    if (err instanceof CourseBuilderError && err.status === 404) notFound()
    throw err
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Link href={`/coach/provider-dashboard/courses/${course.id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-mv-plum">
          <ArrowLeft className="w-4 h-4" /> Back to the builder
        </Link>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          <Eye className="w-3.5 h-3.5" /> Preview -- answers are not saved
        </span>
      </div>
      <CoursePlayer course={JSON.parse(JSON.stringify(course)) as BuilderCourse} audience="author" />
    </div>
  )
}
