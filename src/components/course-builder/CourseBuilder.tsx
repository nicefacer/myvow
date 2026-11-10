'use client'

/**
 * The coach's course builder: outline on the left, the selected item's editor
 * on the right, an optional map of the whole course, autosave throughout.
 *
 * State model: the server is the source of truth. Structural changes (add,
 * delete, duplicate, reorder, move) call the API and then reload the tree.
 * Text and content edits update the local tree immediately and autosave in
 * the background; every write carries the course version (see builder-api.ts)
 * so a second open tab cannot silently overwrite this one.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Download,
  Eye,
  Loader2,
  Lock,
  Map as MapIcon,
  ListTree,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { createBuilderClient, ApiError, type BuilderClient } from './builder-api'
import { CourseOutline, type OutlineIntent, ACTIVITY_ICON } from './CourseOutline'
import { CourseMap } from './CourseMap'
import { CourseSettingsPanel, type CourseDetailsPatch } from './CourseSettingsPanel'
import { ActivityContentEditor } from './ActivityEditors'
import { useAutosave, type SaveStatus } from './useAutosave'
import { BuildBanner, ReviewPanel, useCourseAiJobs } from './AiPanels'
import { PublishingBar } from './PublishingBar'
import { CourseAiContext, type CourseAi } from './ai-context'
import { GENERATABLE_TYPES } from '@/lib/course-builder/ai-schemas'
import { STATUS_LABEL, STATUS_STYLE, type BuilderActivity, type BuilderCourse, type BuilderLesson, type BuilderSection, type Selection } from './types'
import { readinessIssues } from '@/lib/course-builder/readiness'
import { ACTIVITY_LABEL, LESSON_TYPES, type ActivityType } from '@/lib/course-builder/schemas'
import { formatMinutes } from '@/lib/course-builder/structure'
import { toast } from '@/components/ui/use-toast'
import { useModalA11y } from '@/hooks/use-modal-a11y'

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-mv-plum focus:outline-none focus:ring-2 focus:ring-mv-plum/15 disabled:bg-slate-50'
const labelClass = 'block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5'

const LESSON_TYPE_LABEL: Record<(typeof LESSON_TYPES)[number], string> = {
  STANDARD: 'Standard lesson',
  VIDEO: 'Video lesson',
  INTERACTIVE: 'Interactive lesson',
  ASSESSMENT: 'Assessment',
}

type Found =
  | { kind: 'course' }
  | { kind: 'section'; section: BuilderSection; index: number }
  | { kind: 'lesson'; lesson: BuilderLesson; section: BuilderSection }
  | { kind: 'activity'; activity: BuilderActivity; lesson: BuilderLesson; section: BuilderSection }
  | null

function find(course: BuilderCourse, sel: Selection): Found {
  if (sel.kind === 'course') return { kind: 'course' }
  for (const [index, section] of course.sections.entries()) {
    if (sel.kind === 'section' && section.id === sel.id) return { kind: 'section', section, index }
    for (const lesson of section.lessons) {
      if (sel.kind === 'lesson' && lesson.id === sel.id) return { kind: 'lesson', lesson, section }
      for (const activity of lesson.activities) {
        if (sel.kind === 'activity' && activity.id === sel.id) return { kind: 'activity', activity, lesson, section }
      }
    }
  }
  return null
}

/** Autosave for one entity at a time: switching to another entity flushes the first. */
function useEntityAutosave(save: (id: string, patch: Record<string, unknown>) => Promise<void>) {
  const current = useRef<{ id: string; patch: Record<string, unknown> } | null>(null)
  const auto = useAutosave<{ id: string; patch: Record<string, unknown> }>(async (v) => {
    await save(v.id, v.patch)
    if (current.current?.id === v.id) current.current = null
  })
  const schedule = useCallback(
    async (id: string, patch: Record<string, unknown>) => {
      if (current.current && current.current.id !== id) await auto.flush()
      current.current = { id, patch: { ...(current.current?.id === id ? current.current.patch : {}), ...patch } }
      auto.schedule(current.current)
    },
    [auto]
  )
  return { status: auto.status, schedule, flush: auto.flush }
}

function combine(...statuses: SaveStatus[]): SaveStatus {
  if (statuses.includes('error')) return 'error'
  if (statuses.includes('saving')) return 'saving'
  if (statuses.includes('dirty')) return 'dirty'
  if (statuses.includes('saved')) return 'saved'
  return 'idle'
}

export function CourseBuilder({ initialCourse, initialLockedReason }: { initialCourse: BuilderCourse; initialLockedReason: string | null }) {
  const [course, setCourse] = useState<BuilderCourse>(initialCourse)
  const [lockedReason, setLockedReason] = useState<string | null>(initialLockedReason)
  const [selection, setSelection] = useState<Selection>({ kind: 'course' })
  const [view, setView] = useState<'editor' | 'map'>('editor')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<null | { title: string; body: string; action: () => Promise<void> }>(null)
  const confirmRef = useModalA11y<HTMLDivElement>(confirm !== null, { onClose: () => setConfirm(null) })
  const [editorKey, setEditorKey] = useState(0)
  const readOnly = lockedReason !== null

  const clientRef = useRef<BuilderClient | null>(null)
  if (!clientRef.current) {
    clientRef.current = createBuilderClient(initialCourse.id, initialCourse.version, (v) => setCourse((c) => ({ ...c, version: v })))
  }
  const client = clientRef.current

  const reload = useCallback(async () => {
    const data = await client.load()
    client.setVersion(data.course.version)
    setCourse(data.course as BuilderCourse)
    setLockedReason(data.lockedReason)
    return data.course as BuilderCourse
  }, [client])

  const handleError = useCallback(
    async (err: unknown) => {
      const message = err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'
      toast({ title: 'Could not save', description: message, variant: 'destructive' })
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        await reload().catch(() => undefined)
        setEditorKey((k) => k + 1)
      }
      throw err
    },
    [reload]
  )

  // --- Autosaves -----------------------------------------------------------
  const courseSave = useAutosave<CourseDetailsPatch>(async (patch) => {
    await client.updateCourse(patch).catch(handleError)
  })
  const coursePatch = useRef<CourseDetailsPatch>({})

  const sectionSave = useEntityAutosave(async (id, patch) => {
    await client.updateSection(id, patch).catch(handleError)
  })
  const lessonSave = useEntityAutosave(async (id, patch) => {
    await client.updateLesson(id, patch).catch(handleError)
  })
  const activitySave = useEntityAutosave(async (id, patch) => {
    await client.updateActivity(id, patch as { title?: string; content?: unknown }).catch(handleError)
    if ('content' in patch) {
      setCourse((c) => mapActivity(c, id, (a) => ({ ...a, aiDraft: false })))
    }
  })

  const flushAll = useCallback(async () => {
    await Promise.allSettled([courseSave.flush(), sectionSave.flush(), lessonSave.flush(), activitySave.flush()])
  }, [courseSave, sectionSave, lessonSave, activitySave])

  const saveStatus = combine(courseSave.status, sectionSave.status, lessonSave.status, activitySave.status)

  // --- Local updates -------------------------------------------------------
  function updateCourseDetails(patch: CourseDetailsPatch, opts?: { immediate?: boolean }) {
    setCourse((c) => ({ ...c, ...patch }))
    coursePatch.current = { ...coursePatch.current, ...patch }
    const cleaned = { ...coursePatch.current }
    if (cleaned.learningOutcomes) cleaned.learningOutcomes = cleaned.learningOutcomes.map((o) => o.trim()).filter(Boolean)
    courseSave.schedule(cleaned)
    if (opts?.immediate) void courseSave.flush().then(() => (coursePatch.current = {}))
  }
  useEffect(() => {
    if (courseSave.status === 'saved') coursePatch.current = {}
  }, [courseSave.status])

  function updateSection(id: string, patch: Partial<BuilderSection>) {
    setCourse((c) => ({ ...c, sections: c.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
    void sectionSave.schedule(id, patch)
  }
  function updateLesson(id: string, patch: Partial<BuilderLesson>) {
    setCourse((c) => ({
      ...c,
      sections: c.sections.map((s) => ({ ...s, lessons: s.lessons.map((l) => (l.id === id ? { ...l, ...patch } : l)) })),
    }))
    void lessonSave.schedule(id, patch)
  }
  function updateActivity(id: string, patch: { title?: string; content?: unknown }) {
    setCourse((c) => mapActivity(c, id, (a) => ({ ...a, ...patch })))
    void activitySave.schedule(id, patch)
  }

  // --- Structural intents --------------------------------------------------
  async function structural(fn: () => Promise<unknown>, select?: (fresh: BuilderCourse, result: any) => Selection | null) {
    setBusy(true)
    try {
      await flushAll()
      const result = await fn()
      const fresh = await reload()
      const next = select?.(fresh, result)
      if (next) setSelection(next)
    } catch (err) {
      if (!(err instanceof ApiError)) toast({ title: 'Something went wrong', variant: 'destructive' })
      else toast({ title: 'Could not update the course', description: err.message, variant: 'destructive' })
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) await reload().catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }

  async function onIntent(intent: OutlineIntent) {
    switch (intent.type) {
      case 'select':
        await flushAll()
        setSelection(intent.selection)
        setView('editor')
        return
      case 'addSection':
        return structural(
          () => client.createSection(`Section ${course.sections.length + 1}`),
          (_f, r) => ({ kind: 'section', id: r.section.id })
        )
      case 'addLesson': {
        const section = course.sections.find((s) => s.id === intent.sectionId)
        return structural(
          () => client.createLesson(intent.sectionId, `Lesson ${(section?.lessons.length ?? 0) + 1}`),
          (_f, r) => ({ kind: 'lesson', id: r.lesson.id })
        )
      }
      case 'addActivity':
        return structural(
          () => client.createActivity(intent.lessonId, intent.activityType),
          (_f, r) => ({ kind: 'activity', id: r.activity.id })
        )
      case 'duplicate':
        return structural(
          () => client.duplicate(intent.level, intent.id),
          (_f, r) => ({ kind: intent.level, id: r.id })
        )
      case 'delete':
        setConfirm({
          title: `Delete "${intent.title}"?`,
          body:
            intent.level === 'section'
              ? 'This deletes the section with all of its lessons and activities. It cannot be undone.'
              : intent.level === 'lesson'
                ? 'This deletes the lesson with all of its activities. It cannot be undone.'
                : 'This deletes the activity. It cannot be undone.',
          action: () =>
            structural(
              () =>
                intent.level === 'section'
                  ? client.deleteSection(intent.id)
                  : intent.level === 'lesson'
                    ? client.deleteLesson(intent.id)
                    : client.deleteActivity(intent.id),
              () => ({ kind: 'course' })
            ),
        })
        return
      case 'reorderSections':
        return structural(() => client.reorder({ level: 'section', orderedIds: intent.orderedIds }))
      case 'moveLesson':
        return structural(() => client.move({ level: 'lesson', id: intent.id, toSectionId: intent.toSectionId, toIndex: intent.toIndex }))
      case 'moveActivity':
        return structural(() => client.move({ level: 'activity', id: intent.id, toLessonId: intent.toLessonId, toIndex: intent.toIndex }))
    }
  }

  // --- AI --------------------------------------------------------------------
  const { jobs, refresh: refreshJobs } = useCourseAiJobs(client, () => {
    void reload().then(() => setEditorKey((k) => k + 1))
  })
  const courseAi = useMemo<CourseAi>(
    () => ({
      rewrite: async (text, style) => (await client.aiRewrite(text, style)).text,
    }),
    [client]
  )
  const [generating, setGenerating] = useState<string | null>(null)

  async function generate(lessonId: string, type: string) {
    setGenerating(`${lessonId}:${type}`)
    try {
      await flushAll()
      const result = await client.aiActivity(lessonId, type)
      await reload()
      setSelection({ kind: 'activity', id: result.activity.id })
    } catch (err) {
      toast({ title: 'The AI could not draft that', description: (err as Error).message, variant: 'destructive' })
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) await reload().catch(() => undefined)
    } finally {
      setGenerating(null)
    }
  }

  const readiness = useMemo(() => readinessIssues(course), [course])
  const found = find(course, selection)
  const totalMinutes = course.sections.reduce((n, s) => n + s.lessons.reduce((m, l) => m + l.estimatedMinutes, 0), 0)

  // A selection whose item was deleted elsewhere falls back to the course.
  useEffect(() => {
    if (!found) setSelection({ kind: 'course' })
  }, [found])

  return (
    <CourseAiContext.Provider value={readOnly ? null : courseAi}>
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <Link href="/coach/provider-dashboard/courses" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-mv-plum">
            <ArrowLeft className="w-4 h-4" /> My Courses
          </Link>
          <div className="mt-1 flex items-center gap-3 min-w-0">
            <h1 className="truncate text-2xl font-bold tracking-tight text-slate-900">{course.title}</h1>
            <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[course.status]}`}>{STATUS_LABEL[course.status]}</span>
          </div>
          <p className="text-sm text-slate-500">
            {course.sections.length} sections - {course.sections.reduce((n, s) => n + s.lessons.length, 0)} lessons - {formatMinutes(totalMinutes)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SaveIndicator status={saveStatus} busy={busy} />
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button type="button" onClick={() => setView('editor')} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${view === 'editor' ? 'bg-mv-mist text-mv-plum font-semibold' : 'text-slate-600'}`}>
              <ListTree className="w-4 h-4" /> Editor
            </button>
            <button type="button" onClick={() => setView('map')} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${view === 'map' ? 'bg-mv-mist text-mv-plum font-semibold' : 'text-slate-600'}`}>
              <MapIcon className="w-4 h-4" /> Map
            </button>
          </div>
          <Link
            href={`/coach/provider-dashboard/courses/${course.id}/preview`}
            onClick={() => void flushAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-mv-plum hover:text-mv-plum"
          >
            <Eye className="w-4 h-4" /> Preview
          </Link>
          <ExportMenu courseId={course.id} beforeExport={flushAll} />
          {!course.publishedAt && course.status !== 'IN_REVIEW' && course.status !== 'PUBLISHED' && (
            <button
              type="button"
              onClick={() =>
                setConfirm({
                  title: 'Delete this course?',
                  body: 'The course, every section, lesson and activity, and its uploaded files will be removed. This cannot be undone.',
                  action: async () => {
                    try {
                      await client.deleteCourse()
                      window.location.assign('/coach/provider-dashboard/courses')
                    } catch (err) {
                      toast({ title: 'Could not delete', description: (err as Error).message, variant: 'destructive' })
                    }
                  },
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              <Trash2 className="w-4 h-4" /> Delete
            </button>
          )}
        </div>
      </div>

      <PublishingBar
        course={course}
        client={client}
        readyToSubmit={readiness.length === 0}
        flush={flushAll}
        onChanged={async () => {
          await reload()
          await refreshJobs()
          setEditorKey((k) => k + 1)
        }}
      />

      {lockedReason && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <Lock className="w-4 h-4 shrink-0" /> {lockedReason}
        </div>
      )}

      <BuildBanner job={jobs.build} client={client} onChanged={() => void refreshJobs().then(() => reload())} />

      {view === 'map' ? (
        <CourseMap
          course={course}
          onSelect={(s) => {
            void onIntent({ type: 'select', selection: s })
          }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          <aside className="lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3">
            <CourseOutline course={course} selection={selection} readOnly={readOnly || busy} onIntent={(i) => void onIntent(i)} />
          </aside>

          <section aria-label="Editor" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
            {found?.kind === 'course' && (
              <div className="space-y-8">
                <CourseSettingsPanel course={course} readOnly={readOnly} readiness={readiness} onChange={updateCourseDetails} onSelect={(s) => void onIntent({ type: 'select', selection: s })} />
                <ReviewPanel
                  job={jobs.review}
                  client={client}
                  readOnly={readOnly || course.sections.length === 0}
                  onStarted={() => void refreshJobs()}
                  onSelect={(s) => void onIntent({ type: 'select', selection: s })}
                />
              </div>
            )}

            {found?.kind === 'section' && (
              <div className="space-y-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Section {found.index + 1}</p>
                <div>
                  <label className={labelClass} htmlFor="section-title">Section title</label>
                  <input id="section-title" className={inputClass} value={found.section.title} maxLength={150} disabled={readOnly} onChange={(e) => updateSection(found.section.id, { title: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="section-description">Description (optional)</label>
                  <textarea id="section-description" className={inputClass} rows={3} value={found.section.description ?? ''} maxLength={2000} disabled={readOnly} onChange={(e) => updateSection(found.section.id, { description: e.target.value || null })} />
                </div>
                <div>
                  <p className={labelClass}>Lessons</p>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {found.section.lessons.map((l) => (
                      <li key={l.id}>
                        <button type="button" onClick={() => void onIntent({ type: 'select', selection: { kind: 'lesson', id: l.id } })} className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-slate-50">
                          <span className="font-medium text-slate-800">{l.title}</span>
                          <span className="text-xs text-slate-500">{l.activities.length} activities</span>
                        </button>
                      </li>
                    ))}
                    {found.section.lessons.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">No lessons yet.</li>}
                  </ul>
                  {!readOnly && (
                    <button type="button" onClick={() => void onIntent({ type: 'addLesson', sectionId: found.section.id })} className="mt-2 text-sm font-medium text-mv-plum hover:underline">
                      + Add lesson
                    </button>
                  )}
                </div>
              </div>
            )}

            {found?.kind === 'lesson' && (
              <div className="space-y-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{found.section.title}</p>
                <div className="grid gap-4 sm:grid-cols-[1fr_200px_140px]">
                  <div>
                    <label className={labelClass} htmlFor="lesson-title">Lesson title</label>
                    <input id="lesson-title" className={inputClass} value={found.lesson.title} maxLength={150} disabled={readOnly} onChange={(e) => updateLesson(found.lesson.id, { title: e.target.value })} />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="lesson-type">Type</label>
                    <select id="lesson-type" className={inputClass} value={found.lesson.lessonType} disabled={readOnly} onChange={(e) => updateLesson(found.lesson.id, { lessonType: e.target.value as BuilderLesson['lessonType'] })}>
                      {LESSON_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {LESSON_TYPE_LABEL[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="lesson-minutes">Minutes</label>
                    <input
                      id="lesson-minutes"
                      className={inputClass}
                      type="number"
                      min={0}
                      max={1440}
                      value={found.lesson.estimatedMinutes}
                      disabled={readOnly}
                      onChange={(e) => updateLesson(found.lesson.id, { estimatedMinutes: Math.max(0, Math.min(1440, Number.parseInt(e.target.value || '0', 10))) })}
                    />
                  </div>
                </div>
                <div>
                  <label className={labelClass} htmlFor="lesson-summary">Summary (optional)</label>
                  <textarea id="lesson-summary" className={inputClass} rows={3} maxLength={2000} value={found.lesson.summary ?? ''} disabled={readOnly} onChange={(e) => updateLesson(found.lesson.id, { summary: e.target.value || null })} />
                </div>
                <div>
                  <p className={labelClass}>Activities</p>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {found.lesson.activities.map((a) => {
                      const Icon = ACTIVITY_ICON[a.type]
                      return (
                        <li key={a.id}>
                          <button type="button" onClick={() => void onIntent({ type: 'select', selection: { kind: 'activity', id: a.id } })} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-slate-50">
                            <Icon className="w-4 h-4 text-slate-500" />
                            <span className="font-medium text-slate-800 flex-1">{a.title}</span>
                            <span className="text-xs text-slate-500">{ACTIVITY_LABEL[a.type]}</span>
                          </button>
                        </li>
                      )
                    })}
                    {found.lesson.activities.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">No activities yet. Add one from the outline.</li>}
                  </ul>
                </div>
                {!readOnly && (
                  <div className="rounded-xl border border-mv-rose/30 bg-mv-rose/5 p-4">
                    <p className="flex items-center gap-2 text-sm font-semibold text-mv-plum">
                      <Sparkles className="w-4 h-4" /> Draft with AI
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {found.lesson.activities.some((a) => a.type === 'LESSON')
                        ? 'Activities are drafted from this lesson\'s content. Every draft is marked for you to review.'
                        : 'Start by writing the lesson content from its title and summary; activities are then drafted from it.'}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(['LESSON', ...GENERATABLE_TYPES] as const).map((t) => {
                        const key = `${found.lesson.id}:${t}`
                        const hasContent = found.lesson.activities.some((a) => a.type === 'LESSON')
                        const disabled = generating !== null || (t !== 'LESSON' && !hasContent)
                        return (
                          <button
                            key={t}
                            type="button"
                            disabled={disabled}
                            onClick={() => void generate(found.lesson.id, t)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:border-mv-plum hover:text-mv-plum disabled:opacity-40"
                          >
                            {generating === key ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-mv-rose-ink" />}
                            {t === 'LESSON' ? 'Lesson content' : t === 'ASSIGNMENT' ? 'Homework' : ACTIVITY_LABEL[t]}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {found?.kind === 'activity' && (
              <div className="space-y-5" key={`${found.activity.id}:${editorKey}`}>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {found.section.title} / {found.lesson.title} / {ACTIVITY_LABEL[found.activity.type as ActivityType]}
                </p>
                {found.activity.aiDraft && (
                  <div className="flex items-start gap-2 rounded-xl border border-mv-rose/30 bg-mv-rose/5 px-4 py-3 text-sm text-mv-plum">
                    <Sparkles className="w-4 h-4 mt-0.5 shrink-0" />
                    This is an AI draft. Read it carefully, correct anything that is inaccurate or unsafe, then make any edit to mark it reviewed.
                  </div>
                )}
                <div>
                  <label className={labelClass} htmlFor="activity-title">Title</label>
                  <input id="activity-title" className={inputClass} value={found.activity.title} maxLength={150} disabled={readOnly} onChange={(e) => updateActivity(found.activity.id, { title: e.target.value })} />
                </div>
                <ActivityContentEditor
                  type={found.activity.type}
                  content={found.activity.content}
                  courseId={course.id}
                  readOnly={readOnly}
                  onChange={(content) => updateActivity(found.activity.id, { content })}
                />
              </div>
            )}
          </section>
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" aria-hidden="true" onClick={() => setConfirm(null)} />
          <div ref={confirmRef} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body" className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 id="confirm-title" className="text-lg font-bold text-slate-900">
              {confirm.title}
            </h2>
            <p id="confirm-body" className="mt-2 text-sm text-slate-600">{confirm.body}</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirm(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirm.action
                  setConfirm(null)
                  await action()
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </CourseAiContext.Provider>
  )
}

function mapActivity(c: BuilderCourse, id: string, fn: (a: BuilderActivity) => BuilderActivity): BuilderCourse {
  return {
    ...c,
    sections: c.sections.map((s) => ({
      ...s,
      lessons: s.lessons.map((l) => ({ ...l, activities: l.activities.map((a) => (a.id === id ? fn(a) : a)) })),
    })),
  }
}

function SaveIndicator({ status, busy }: { status: SaveStatus; busy: boolean }) {
  if (busy || status === 'saving') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-500" aria-live="polite">
        <Loader2 className="w-4 h-4 animate-spin" /> Saving...
      </span>
    )
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-red-600" aria-live="polite">
        <CloudOff className="w-4 h-4" /> Not saved
      </span>
    )
  }
  if (status === 'dirty') return <span className="text-sm text-slate-500" aria-live="polite">Unsaved changes</span>
  if (status === 'saved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-emerald-600" aria-live="polite">
        <CheckCircle2 className="w-4 h-4" /> Saved
      </span>
    )
  }
  return null
}

function ExportMenu({ courseId, beforeExport }: { courseId: string; beforeExport: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  async function go(format: 'json' | 'h5p') {
    setOpen(false)
    await beforeExport()
    window.location.assign(`/api/coach/courses/${courseId}/export?format=${format}`)
  }
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-mv-plum hover:text-mv-plum">
        <Download className="w-4 h-4" aria-hidden="true" /> Export
      </button>
      {open && (
        // Escape from any option inside closes the panel (keydown bubbles up from the buttons).
        // eslint-disable-next-line jsx-a11y/no-static-element-interactions
        <div
          className="absolute right-0 top-11 z-20 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
          onMouseLeave={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
          }}
        >
          <button type="button" onClick={() => void go('json')} className="block w-full px-4 py-2 text-left text-sm hover:bg-slate-50">
            <span className="font-medium text-slate-800">Course file (.json)</span>
            <span className="block text-xs text-slate-500">Back up or copy this course into MyVow</span>
          </button>
          <button type="button" onClick={() => void go('h5p')} className="block w-full px-4 py-2 text-left text-sm hover:bg-slate-50">
            <span className="font-medium text-slate-800">H5P package (.h5p)</span>
            <span className="block text-xs text-slate-500">Open in Moodle, WordPress H5P or Lumi</span>
          </button>
        </div>
      )}
    </div>
  )
}
