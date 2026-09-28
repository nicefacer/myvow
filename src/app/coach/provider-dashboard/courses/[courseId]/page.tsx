import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { CourseBuilderError, getCourseTree, lockedReason } from '@/lib/course-builder/repository'
import { CourseBuilder } from '@/components/course-builder/CourseBuilder'
import type { BuilderCourse } from '@/components/course-builder/types'

export const metadata = { title: 'Course Builder | MyVow' }

export const dynamic = 'force-dynamic'

export default async function CourseBuilderPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const user = await requireUser('/auth/o/login')
  let course
  try {
    course = await getCourseTree({ userId: user.id, role: user.role }, courseId)
  } catch (err) {
    if (err instanceof CourseBuilderError && err.status === 404) notFound()
    throw err
  }
  // Dates become strings exactly as the JSON API would send them, so the
  // builder sees one shape whether it was server-rendered or reloaded.
  const initial = JSON.parse(JSON.stringify(course)) as BuilderCourse
  return <CourseBuilder initialCourse={initial} initialLockedReason={lockedReason(course.status)} />
}
