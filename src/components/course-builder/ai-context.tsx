'use client'

/**
 * Makes the course's AI rewrite available to every rich-text editor inside
 * the builder without threading a prop through each activity editor. Outside
 * a builder (no provider) the rewrite menu simply does not appear.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { createContext, useContext } from 'react'
import type { RewriteStyle } from '@/lib/course-builder/ai-schemas'

export type CourseAi = { rewrite: (text: string, style: RewriteStyle) => Promise<string> }

export const CourseAiContext = createContext<CourseAi | null>(null)

export function useCourseAi(): CourseAi | null {
  return useContext(CourseAiContext)
}
