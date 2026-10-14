import { requireUser } from '@/lib/session'
import { canAuthorCourses } from '@/lib/course-builder/access'
import { listOwnCourses } from '@/lib/course-builder/repository'
import { CoursesDashboard } from '@/components/course-builder/CoursesDashboard'

export const metadata = { title: 'My Courses | MyVow' }

export const dynamic = 'force-dynamic'

/**
 * My Courses: every course this coach has authored, and the tools to create
 * one -- from scratch or from a course file. The builder itself lives at
 * ./[courseId].
 */
export default async function CoachCoursesPage() {
  const user = await requireUser('/auth/o/login')
  const actor = { userId: user.id, role: user.role }

  if (!canAuthorCourses(actor.role)) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <h1 className="text-xl font-bold text-slate-900">My Courses</h1>
        <p className="mt-2 text-sm text-slate-500">Course authoring is available to coaches. Your account does not have the coach role.</p>
      </div>
    )
  }

  const courses = await listOwnCourses(actor)
  return (
    <CoursesDashboard
      courses={courses.map((c) => ({
        ...c,
        updatedAt: c.updatedAt.toISOString(),
        publishedAt: c.publishedAt ? c.publishedAt.toISOString() : null,
      }))}
    />
  )
}
