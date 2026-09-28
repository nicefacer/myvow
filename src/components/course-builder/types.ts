/**
 * The course tree as the builder UI holds it (the JSON shape of
 * GET /api/coach/courses/[courseId]).
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { ActivityType, LessonType } from '@/lib/course-builder/schemas'

export type BuilderActivity = {
  id: string
  lessonId: string
  type: ActivityType
  title: string
  position: number
  content: unknown
  aiDraft: boolean
}

export type BuilderLesson = {
  id: string
  sectionId: string
  title: string
  summary: string | null
  lessonType: LessonType
  estimatedMinutes: number
  position: number
  activities: BuilderActivity[]
}

export type BuilderSection = {
  id: string
  courseId: string
  title: string
  description: string | null
  position: number
  lessons: BuilderLesson[]
}

export type CourseStatus = 'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'PUBLISHED' | 'ARCHIVED'

export type BuilderCourse = {
  id: string
  slug: string
  title: string
  subtitle: string | null
  description: string
  category: string | null
  audience: string | null
  thumbnailMediaId: string | null
  learningOutcomes: string[]
  priceCents: number
  currency: string
  status: CourseStatus
  visibility: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
  version: number
  publishedAt: string | null
  updatedAt: string
  /** Slice 11: the release students see, and a reviewer's note. */
  liveReleaseId?: string | null
  reviewNote?: string | null
  sections: BuilderSection[]
}

export type Selection =
  | { kind: 'course' }
  | { kind: 'section'; id: string }
  | { kind: 'lesson'; id: string }
  | { kind: 'activity'; id: string }

export const STATUS_LABEL: Record<CourseStatus, string> = {
  DRAFT: 'Draft',
  IN_REVIEW: 'In review',
  CHANGES_REQUESTED: 'Changes requested',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
}

export const STATUS_STYLE: Record<CourseStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  IN_REVIEW: 'bg-amber-100 text-amber-800',
  CHANGES_REQUESTED: 'bg-orange-100 text-orange-800',
  PUBLISHED: 'bg-emerald-100 text-emerald-800',
  ARCHIVED: 'bg-slate-200 text-slate-500',
}
