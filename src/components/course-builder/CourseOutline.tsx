'use client'

/**
 * The course outline: Course -> Sections -> Lessons -> Activities, with
 * expand/collapse, drag-and-drop (reorder within a parent and move between
 * parents), duplicate and delete. Keyboard users get move up/down buttons in
 * each row's menu, so ordering never depends on a mouse.
 *
 * Every change is reported upward as an intent; the builder performs the API
 * call and reloads, so this component holds no copy of the course.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Copy,
  FileText,
  GripVertical,
  HelpCircle,
  Layers,
  Lightbulb,
  MoreHorizontal,
  BookText,
  PenLine,
  Plus,
  Settings2,
  SquareStack,
  Trash2,
  ArrowUp,
  ArrowDown,
  Video,
  Sparkles,
} from 'lucide-react'
import { ACTIVITY_LABEL, ACTIVITY_TYPES, type ActivityType } from '@/lib/course-builder/schemas'
import type { BuilderCourse, Selection } from './types'

export const ACTIVITY_ICON: Record<ActivityType, typeof FileText> = {
  LESSON: FileText,
  VIDEO: Video,
  QUIZ: HelpCircle,
  REFLECTION: Lightbulb,
  WORKSHEET: ClipboardList,
  JOURNAL: BookText,
  ASSIGNMENT: PenLine,
  FLASHCARDS: SquareStack,
}

export type OutlineIntent =
  | { type: 'select'; selection: Selection }
  | { type: 'addSection' }
  | { type: 'addLesson'; sectionId: string }
  | { type: 'addActivity'; lessonId: string; activityType: ActivityType }
  | { type: 'duplicate'; level: 'section' | 'lesson' | 'activity'; id: string }
  | { type: 'delete'; level: 'section' | 'lesson' | 'activity'; id: string; title: string }
  | { type: 'reorderSections'; orderedIds: string[] }
  | { type: 'moveLesson'; id: string; toSectionId: string; toIndex: number }
  | { type: 'moveActivity'; id: string; toLessonId: string; toIndex: number }

type DragLevel = 'section' | 'lesson' | 'activity'
type Drag = { level: DragLevel; id: string } | null

function isSelected(sel: Selection, kind: Selection['kind'], id?: string) {
  return sel.kind === kind && (kind === 'course' || (sel as { id: string }).id === id)
}

export function CourseOutline({
  course,
  selection,
  readOnly,
  onIntent,
}: {
  course: BuilderCourse
  selection: Selection
  readOnly: boolean
  onIntent: (intent: OutlineIntent) => void
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [drag, setDrag] = useState<Drag>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const sectionIds = course.sections.map((s) => s.id)

  function moveSection(id: string, delta: number) {
    const i = sectionIds.indexOf(id)
    const j = i + delta
    if (j < 0 || j >= sectionIds.length) return
    const next = [...sectionIds]
    ;[next[i], next[j]] = [next[j], next[i]]
    onIntent({ type: 'reorderSections', orderedIds: next })
  }

  function dropOnSection(sectionId: string, index: number) {
    if (!drag) return
    if (drag.level === 'section' && drag.id !== sectionId) {
      const next = sectionIds.filter((id) => id !== drag.id)
      next.splice(next.indexOf(sectionId), 0, drag.id)
      onIntent({ type: 'reorderSections', orderedIds: next })
    } else if (drag.level === 'lesson') {
      onIntent({ type: 'moveLesson', id: drag.id, toSectionId: sectionId, toIndex: index })
    }
  }

  function dropOnLesson(lessonId: string, index: number) {
    if (drag?.level === 'activity') onIntent({ type: 'moveActivity', id: drag.id, toLessonId: lessonId, toIndex: index })
  }

  const dragProps = (level: 'section' | 'lesson' | 'activity', id: string) =>
    readOnly
      ? {}
      : {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.stopPropagation()
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', id)
            setDrag({ level, id })
          },
          onDragEnd: () => {
            setDrag(null)
            setDropTarget(null)
          },
        }

  const dropProps = (key: string, accepts: DragLevel[], onDrop: () => void) =>
    readOnly
      ? {}
      : {
          onDragOver: (e: React.DragEvent) => {
            if (drag && accepts.includes(drag.level)) {
              e.preventDefault()
              e.stopPropagation()
              setDropTarget(key)
            }
          },
          onDragLeave: () => setDropTarget((t) => (t === key ? null : t)),
          onDrop: (e: React.DragEvent) => {
            e.preventDefault()
            e.stopPropagation()
            setDropTarget(null)
            onDrop()
            setDrag(null)
          },
        }

  function RowMenu({
    id,
    level,
    title,
    onUp,
    onDown,
  }: {
    id: string
    level: 'section' | 'lesson' | 'activity'
    title: string
    onUp?: () => void
    onDown?: () => void
  }) {
    if (readOnly) return null
    const open = menu === id
    return (
      <div className="relative shrink-0">
        <button
          type="button"
          aria-label={`Actions for ${title}`}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation()
            setMenu(open ? null : id)
          }}
          className="p-1 rounded text-slate-500 hover:bg-slate-200 hover:text-slate-700"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
        {open && (
          <div
            role="menu"
            tabIndex={-1}
            aria-label={`Actions for ${title}`}
            className="absolute right-0 top-7 z-20 w-40 rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
            onMouseLeave={() => setMenu(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setMenu(null)
              }
            }}
          >
            {onUp && (
              <MenuItem icon={ArrowUp} label="Move up" onClick={() => { setMenu(null); onUp() }} />
            )}
            {onDown && (
              <MenuItem icon={ArrowDown} label="Move down" onClick={() => { setMenu(null); onDown() }} />
            )}
            <MenuItem icon={Copy} label="Duplicate" onClick={() => { setMenu(null); onIntent({ type: 'duplicate', level, id }) }} />
            <MenuItem icon={Trash2} label="Delete" danger onClick={() => { setMenu(null); onIntent({ type: 'delete', level, id, title }) }} />
          </div>
        )}
      </div>
    )
  }

  const rowBase = 'group flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm cursor-pointer'
  // Selecting a row: the button's click bubbles to the row's onClick, so it needs no handler of its own.
  const titleButton = 'truncate flex-1 min-w-0 text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mv-plum'
  const rowState = (active: boolean) => (active ? 'bg-mv-mist text-mv-plum font-semibold' : 'text-slate-700 hover:bg-slate-100')

  return (
    <nav aria-label="Course outline" className="space-y-1">
      {/* The whole row is clickable for the mouse; the title button is the keyboard/AT path. */}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div className={`${rowBase} ${rowState(isSelected(selection, 'course'))}`} onClick={() => onIntent({ type: 'select', selection: { kind: 'course' } })}>
        <Settings2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        <button type="button" className={titleButton} aria-current={isSelected(selection, 'course') ? 'true' : undefined}>
          Course details
        </button>
      </div>

      {course.sections.map((section, si) => {
        const open = !collapsed.has(section.id)
        return (
          <div key={section.id} className={`rounded-xl ${dropTarget === `s:${section.id}` ? 'ring-2 ring-mv-rose/60' : ''}`} {...dropProps(`s:${section.id}`, ['section', 'lesson'], () => dropOnSection(section.id, section.lessons.length))}>
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
            <div
              className={`${rowBase} ${rowState(isSelected(selection, 'section', section.id))}`}
              onClick={() => onIntent({ type: 'select', selection: { kind: 'section', id: section.id } })}
              {...dragProps('section', section.id)}
            >
              {!readOnly && <GripVertical className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden />}
              <button
                type="button"
                aria-label={open ? 'Collapse section' : 'Expand section'}
                aria-expanded={open}
                onClick={(e) => {
                  e.stopPropagation()
                  toggle(section.id)
                }}
                className="shrink-0 text-slate-500"
              >
                {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
              <Layers className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
              <button type="button" className={titleButton} aria-current={isSelected(selection, 'section', section.id) ? 'true' : undefined}>
                <span className="text-slate-500 mr-1">{si + 1}.</span>
                {section.title}
              </button>
              <RowMenu
                id={section.id}
                level="section"
                title={section.title}
                onUp={si > 0 ? () => moveSection(section.id, -1) : undefined}
                onDown={si < course.sections.length - 1 ? () => moveSection(section.id, 1) : undefined}
              />
            </div>

            {open && (
              <div className="ml-5 border-l border-slate-200 pl-2 space-y-0.5">
                {section.lessons.map((lesson, li) => {
                  const lessonOpen = !collapsed.has(lesson.id)
                  return (
                    <div
                      key={lesson.id}
                      className={dropTarget === `l:${lesson.id}` ? 'rounded-lg ring-2 ring-mv-rose/60' : ''}
                      {...dropProps(`l:${lesson.id}`, ['activity', 'lesson'], () =>
                        drag?.level === 'lesson' ? dropOnSection(section.id, li) : dropOnLesson(lesson.id, lesson.activities.length)
                      )}
                    >
                      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
                      <div className={`${rowBase} ${rowState(isSelected(selection, 'lesson', lesson.id))}`} onClick={() => onIntent({ type: 'select', selection: { kind: 'lesson', id: lesson.id } })} {...dragProps('lesson', lesson.id)}>
                        {!readOnly && <GripVertical className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden />}
                        <button
                          type="button"
                          aria-label={lessonOpen ? 'Collapse lesson' : 'Expand lesson'}
                          aria-expanded={lessonOpen}
                          onClick={(e) => {
                            e.stopPropagation()
                            toggle(lesson.id)
                          }}
                          className="shrink-0 text-slate-500"
                        >
                          {lessonOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </button>
                        <BookOpen className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
                        <button type="button" className={titleButton} aria-current={isSelected(selection, 'lesson', lesson.id) ? 'true' : undefined}>
                          {lesson.title}
                        </button>
                        <RowMenu
                          id={lesson.id}
                          level="lesson"
                          title={lesson.title}
                          onUp={li > 0 ? () => onIntent({ type: 'moveLesson', id: lesson.id, toSectionId: section.id, toIndex: li - 1 }) : undefined}
                          onDown={li < section.lessons.length - 1 ? () => onIntent({ type: 'moveLesson', id: lesson.id, toSectionId: section.id, toIndex: li + 1 }) : undefined}
                        />
                      </div>

                      {lessonOpen && (
                        <div className="ml-5 border-l border-slate-100 pl-2 space-y-0.5">
                          {lesson.activities.map((activity, ai) => {
                            const Icon = ACTIVITY_ICON[activity.type]
                            return (
                              // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
                              <div
                                key={activity.id}
                                className={`${rowBase} ${rowState(isSelected(selection, 'activity', activity.id))} ${dropTarget === `a:${activity.id}` ? 'ring-2 ring-mv-rose/60' : ''}`}
                                onClick={() => onIntent({ type: 'select', selection: { kind: 'activity', id: activity.id } })}
                                {...dragProps('activity', activity.id)}
                                {...dropProps(`a:${activity.id}`, ['activity'], () => dropOnLesson(lesson.id, ai))}
                              >
                                {!readOnly && <GripVertical className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden />}
                                <Icon className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
                                <button type="button" className={titleButton} aria-current={isSelected(selection, 'activity', activity.id) ? 'true' : undefined}>
                                  {activity.title}
                                </button>
                                {activity.aiDraft && <Sparkles className="w-3.5 h-3.5 text-mv-rose-ink shrink-0" aria-label="Unreviewed AI draft" />}
                                <RowMenu
                                  id={activity.id}
                                  level="activity"
                                  title={activity.title}
                                  onUp={ai > 0 ? () => onIntent({ type: 'moveActivity', id: activity.id, toLessonId: lesson.id, toIndex: ai - 1 }) : undefined}
                                  onDown={ai < lesson.activities.length - 1 ? () => onIntent({ type: 'moveActivity', id: activity.id, toLessonId: lesson.id, toIndex: ai + 1 }) : undefined}
                                />
                              </div>
                            )
                          })}
                          {!readOnly &&
                            (adding === lesson.id ? (
                              <div className="grid grid-cols-2 gap-1 p-1.5 rounded-lg bg-slate-50 border border-slate-200">
                                {ACTIVITY_TYPES.map((t) => {
                                  const Icon = ACTIVITY_ICON[t]
                                  return (
                                    <button
                                      key={t}
                                      type="button"
                                      onClick={() => {
                                        setAdding(null)
                                        onIntent({ type: 'addActivity', lessonId: lesson.id, activityType: t })
                                      }}
                                      className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-slate-700 hover:bg-white hover:text-mv-plum"
                                    >
                                      <Icon className="w-3.5 h-3.5" /> {ACTIVITY_LABEL[t]}
                                    </button>
                                  )
                                })}
                                <button type="button" onClick={() => setAdding(null)} className="col-span-2 text-xs text-slate-500 py-1 hover:text-slate-800">
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button type="button" onClick={() => setAdding(lesson.id)} className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-500 hover:text-mv-plum">
                                <Plus className="w-3.5 h-3.5" /> Add activity
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  )
                })}
                {!readOnly && (
                  <button type="button" onClick={() => onIntent({ type: 'addLesson', sectionId: section.id })} className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-500 hover:text-mv-plum">
                    <Plus className="w-3.5 h-3.5" /> Add lesson
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}

      {!readOnly && (
        <button
          type="button"
          onClick={() => onIntent({ type: 'addSection' })}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 hover:border-mv-plum hover:text-mv-plum"
        >
          <Plus className="w-4 h-4" /> Add section
        </button>
      )}
    </nav>
  )
}

function MenuItem({ icon: Icon, label, onClick, danger }: { icon: typeof Copy; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${danger ? 'text-red-600 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-50'}`}
    >
      <Icon className="w-4 h-4" aria-hidden="true" /> {label}
    </button>
  )
}
