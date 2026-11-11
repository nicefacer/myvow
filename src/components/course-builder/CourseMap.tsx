'use client'

/**
 * The course as a graph: Course -> Section -> Lesson -> Activity, laid out as
 * a left-to-right flow so a coach can see the shape of the whole course at a
 * glance (the "React Flow" view in the brief). Every node is a button that
 * selects it in the builder. Structure edits happen in the outline, which is
 * keyboard-accessible; this view is for orientation.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { GraduationCap, Layers, BookOpen, Sparkles } from 'lucide-react'
import { ACTIVITY_ICON } from './CourseOutline'
import type { BuilderCourse, Selection } from './types'
import { formatMinutes } from '@/lib/course-builder/structure'

export function CourseMap({ course, onSelect }: { course: BuilderCourse; onSelect: (s: Selection) => void }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-[radial-gradient(circle,_#e2e8f0_1px,_transparent_1px)] [background-size:18px_18px] p-6">
      <div className="flex items-start gap-10 min-w-max">
        <button
          type="button"
          onClick={() => onSelect({ kind: 'course' })}
          className="relative w-56 shrink-0 rounded-2xl border-2 border-mv-plum bg-white p-4 text-left shadow-sm hover:shadow-md"
        >
          <GraduationCap className="w-5 h-5 text-mv-plum mb-2" />
          <div className="font-bold text-slate-900 leading-snug">{course.title}</div>
          <div className="text-xs text-slate-500 mt-1">
            {course.sections.length} sections -{' '}
            {formatMinutes(course.sections.reduce((n, s) => n + s.lessons.reduce((m, l) => m + l.estimatedMinutes, 0), 0))}
          </div>
          {course.sections.length > 0 && <span className="absolute -right-10 top-1/2 h-0.5 w-10 bg-slate-300" aria-hidden />}
        </button>

        <div className="flex flex-col gap-6 border-l-2 border-slate-300 pl-6">
          {course.sections.length === 0 && <p className="text-sm text-slate-500">Add a section in the outline to start mapping the course.</p>}
          {course.sections.map((section, si) => (
            <div key={section.id} className="flex items-start gap-8">
              <button
                type="button"
                onClick={() => onSelect({ kind: 'section', id: section.id })}
                className="relative w-52 shrink-0 rounded-xl border border-slate-300 bg-white p-3 text-left shadow-sm hover:border-mv-plum"
              >
                <span className="absolute -left-6 top-1/2 h-0.5 w-6 bg-slate-300" aria-hidden />
                <Layers className="w-4 h-4 text-slate-500 mb-1" />
                <div className="text-xs text-slate-500">Section {si + 1}</div>
                <div className="font-semibold text-slate-800 text-sm leading-snug">{section.title}</div>
              </button>
              <div className="flex flex-col gap-3 border-l-2 border-slate-200 pl-6">
                {section.lessons.length === 0 && <span className="text-xs text-slate-500 py-2">No lessons yet</span>}
                {section.lessons.map((lesson) => (
                  <div key={lesson.id} className="relative flex items-start gap-3">
                    <span className="absolute -left-6 top-5 h-0.5 w-6 bg-slate-200" aria-hidden />
                    <button
                      type="button"
                      onClick={() => onSelect({ kind: 'lesson', id: lesson.id })}
                      className="w-48 shrink-0 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-mv-plum"
                    >
                      <BookOpen className="w-4 h-4 text-slate-500 mb-1" />
                      <div className="text-sm font-medium text-slate-800 leading-snug">{lesson.title}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{formatMinutes(lesson.estimatedMinutes)}</div>
                    </button>
                    <div className="flex flex-wrap gap-1.5 max-w-md pt-1">
                      {lesson.activities.map((a) => {
                        const Icon = ACTIVITY_ICON[a.type]
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => onSelect({ kind: 'activity', id: a.id })}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 hover:border-mv-plum hover:text-mv-plum"
                          >
                            <Icon className="w-3.5 h-3.5" /> {a.title}
                            {a.aiDraft && <Sparkles className="w-3 h-3 text-mv-rose-ink" aria-label="Unreviewed AI draft" />}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
