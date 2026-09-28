import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { prisma } from '@/lib/prisma'
import { studentCourse } from '@/lib/course-builder/learning'
import { CourseBuilderError } from '@/lib/course-builder/repository'
import { StudentCoursePlayer } from '@/components/learn/StudentCoursePlayer'
import { PurchasePending } from '@/components/learn/PurchasePending'
import type { PlayableCourse } from '@/components/course-builder/CoursePlayer'

export const metadata = { title: 'Course · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StudentCoursePage({ params, searchParams }: { params: Promise<{ courseId: string }>; searchParams: Promise<{ purchase?: string }> }) {
  const [{ courseId }, { purchase }] = await Promise.all([params, searchParams])
  const user = await requireUser('/auth/c/login')
  let data
  try {
    data = await studentCourse(user.id, courseId)
  } catch (err) {
    if (!(err instanceof CourseBuilderError) || err.status !== 404) throw err
    // Back from Stripe before the webhook: show a pending state, not a 404.
    if (purchase === 'complete' && /^[0-9a-f-]{36}$/i.test(courseId)) {
      const pending = await prisma.coachCourseEnrollment.count({ where: { courseId, userId: user.id, status: 'PENDING_PAYMENT' } })
      if (pending > 0) return <PurchasePending />
    }
    notFound()
  }
  const course: PlayableCourse = { title: data.course.course.title, sections: data.course.sections }
  return (
    <div className="space-y-4">
      <Link href="/client/dashboard/courses" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-mv-plum">
        <ArrowLeft className="h-4 w-4" /> My Courses
      </Link>
      <StudentCoursePlayer courseId={courseId} course={course} progress={data.progress} responses={data.responses} complete={Boolean(data.completedAt)} />
    </div>
  )
}
