'use client'

import { useMemo } from 'react'
import { CoursePlayer, studentBackend, type ActivityProgress, type PlayableCourse } from '@/components/course-builder/CoursePlayer'

/** The course player wired to the server for an enrolled student. */
export function StudentCoursePlayer({
  courseId,
  course,
  progress,
  responses,
  complete,
}: {
  courseId: string
  course: PlayableCourse
  progress: Record<string, ActivityProgress>
  responses: Record<string, unknown>
  complete: boolean
}) {
  const backend = useMemo(() => studentBackend(courseId), [courseId])
  return <CoursePlayer course={course} backend={backend} initialProgress={progress} initialResponses={responses} initiallyComplete={complete} />
}
