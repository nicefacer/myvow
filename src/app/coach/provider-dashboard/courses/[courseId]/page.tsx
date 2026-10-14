import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { AI_BUILDING_REASON, CourseBuilderError, getCourseTree, lockedReason } from '@/lib/course-builder/repository'
import { prisma } from '@/lib/prisma'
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
  const building = await prisma.coachCourseAiJob.count({
    where: { courseId: course.id, kind: 'BUILD_COURSE', status: { in: ['QUEUED', 'RUNNING'] } },
  })
  return (
    <CourseBuilder
      initialCourse={initial}
      initialLockedReason={lockedReason(course.status) ?? (building > 0 ? AI_BUILDING_REASON : null)}
    />
  )
}
