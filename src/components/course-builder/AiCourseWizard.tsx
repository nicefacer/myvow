'use client'

/**
 * Generate a course with AI: describe it, review and edit the outline the
 * Planner proposes, choose which activities to draft, then build. Nothing is
 * created until the coach approves the outline, and everything the AI writes
 * arrives marked as a draft to be reviewed.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { aiBuildRequest, aiOutlineRequest } from './builder-api'
import { GENERATABLE_TYPES, OUTLINE_LIMITS, type CourseOutline, type GeneratableType } from '@/lib/course-builder/ai-schemas'
import { ACTIVITY_LABEL } from '@/lib/course-builder/schemas'
import { toast } from '@/components/ui/use-toast'
import { useModalA11y } from '@/hooks/use-modal-a11y'

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-mv-plum focus:outline-none focus:ring-2 focus:ring-mv-plum/15'
const labelClass = 'block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5'

const TYPE_HINT: Record<GeneratableType, string> = {
  QUIZ: 'Checks understanding',
  REFLECTION: 'Questions + self-assessment',
  JOURNAL: 'Private prompts',
  WORKSHEET: 'Printable exercise',
  ASSIGNMENT: 'Homework for the week',
  FLASHCARDS: 'Key ideas to remember',
}

export function AiCourseWizard({ onClose }: { onClose: () => void }) {
  const panelRef = useModalA11y<HTMLDivElement>(true, { onClose })
  const router = useRouter()
  const [step, setStep] = useState<'describe' | 'outline'>('describe')
  const [prompt, setPrompt] = useState('')
  const [audience, setAudience] = useState('Couples')
  const [sectionCount, setSectionCount] = useState(4)
  const [lessonsPerSection, setLessonsPerSection] = useState(3)
  const [outline, setOutline] = useState<CourseOutline | null>(null)
  const [types, setTypes] = useState<Set<GeneratableType>>(new Set(['QUIZ', 'REFLECTION']))
  const [words, setWords] = useState(800)
  const [busy, setBusy] = useState(false)

  async function plan(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const { outline: o } = await aiOutlineRequest({ prompt: prompt.trim(), audience: audience.trim() || undefined, sectionCount, lessonsPerSection })
      setOutline(o)
      setStep('outline')
    } catch (err) {
      toast({ title: 'Could not plan the course', description: (err as Error).message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  async function build() {
    if (!outline) return
    setBusy(true)
    try {
      const { courseId } = await aiBuildRequest({ outline, activityTypes: [...types], wordsPerLesson: words, audience: audience.trim() || undefined })
      router.push(`/coach/provider-dashboard/courses/${courseId}`)
    } catch (err) {
      toast({ title: 'Could not start the build', description: (err as Error).message, variant: 'destructive' })
      setBusy(false)
    }
  }

  const lessonCount = outline?.sections.reduce((n, s) => n + s.lessons.length, 0) ?? 0
  const setSection = (i: number, patch: Partial<CourseOutline['sections'][number]>) =>
    outline && setOutline({ ...outline, sections: outline.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) })

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/40 p-2 sm:p-8">
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="ai-wizard-title" className="relative w-full max-w-3xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 id="ai-wizard-title" className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Sparkles className="w-5 h-5 text-mv-rose-ink" /> Generate a course with AI
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 -m-1 rounded-lg text-slate-500 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {step === 'describe' && (
          <form onSubmit={plan} className="space-y-5 p-6">
            <div>
              <label className={labelClass} htmlFor="ai-prompt">What should the course teach?</label>
              <textarea
                id="ai-prompt"
                required
                minLength={10}
                maxLength={2000}
                rows={4}
                className={inputClass}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. An 8-week course helping couples rebuild trust after infidelity, grounded in forgiveness and practical communication habits."
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className={labelClass} htmlFor="ai-audience">Written for</label>
                <input id="ai-audience" className={inputClass} maxLength={60} value={audience} onChange={(e) => setAudience(e.target.value)} />
              </div>
              <div>
                <label className={labelClass} htmlFor="ai-sections">Sections</label>
                <input id="ai-sections" type="number" className={inputClass} min={OUTLINE_LIMITS.minSections} max={OUTLINE_LIMITS.maxSections} value={sectionCount} onChange={(e) => setSectionCount(clamp(e.target.value, OUTLINE_LIMITS.minSections, OUTLINE_LIMITS.maxSections))} />
              </div>
              <div>
                <label className={labelClass} htmlFor="ai-lessons">Lessons per section</label>
                <input id="ai-lessons" type="number" className={inputClass} min={OUTLINE_LIMITS.minLessons} max={OUTLINE_LIMITS.maxLessonsPerSection} value={lessonsPerSection} onChange={(e) => setLessonsPerSection(clamp(e.target.value, OUTLINE_LIMITS.minLessons, OUTLINE_LIMITS.maxLessonsPerSection))} />
              </div>
            </div>
            <p className="text-xs text-slate-500">
              You will review and edit the outline before anything is written. Everything the AI drafts is marked as a draft for you to check before the course can be submitted.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                Cancel
              </button>
              <button type="submit" disabled={busy || prompt.trim().length < 10} className="inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {busy ? 'Planning...' : 'Plan the course'}
              </button>
            </div>
          </form>
        )}

        {step === 'outline' && outline && (
          <div className="space-y-6 p-6">
            <button type="button" onClick={() => setStep('describe')} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-mv-plum">
              <ArrowLeft className="w-4 h-4" /> Change the request
            </button>
            <div className="space-y-3">
              <div>
                <label className={labelClass} htmlFor="ai-title">Title</label>
                <input id="ai-title" className={inputClass} maxLength={150} value={outline.title} onChange={(e) => setOutline({ ...outline, title: e.target.value })} />
              </div>
              <div>
                <label className={labelClass} htmlFor="ai-description">Description</label>
                <textarea id="ai-description" className={inputClass} rows={3} maxLength={4000} value={outline.description} onChange={(e) => setOutline({ ...outline, description: e.target.value })} />
              </div>
              <div>
                <p className={labelClass}>Learning outcomes</p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {outline.learningOutcomes.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="space-y-4">
              {outline.sections.map((s, si) => (
                <div key={si} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-500">{si + 1}.</span>
                    <input className={`${inputClass} font-semibold`} maxLength={150} value={s.title} aria-label={`Section ${si + 1} title`} onChange={(e) => setSection(si, { title: e.target.value })} />
                    {outline.sections.length > 1 && (
                      <button type="button" aria-label={`Remove section ${si + 1}`} className="p-1 text-slate-500 hover:text-red-600" onClick={() => setOutline({ ...outline, sections: outline.sections.filter((_, j) => j !== si) })}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <ul className="mt-3 space-y-2 pl-6">
                    {s.lessons.map((l, li) => (
                      <li key={li} className="flex items-start gap-2">
                        <div className="flex-1 space-y-1">
                          <input
                            className={inputClass}
                            maxLength={150}
                            value={l.title}
                            aria-label={`Lesson ${li + 1} title`}
                            onChange={(e) => setSection(si, { lessons: s.lessons.map((x, j) => (j === li ? { ...x, title: e.target.value } : x)) })}
                          />
                          <p className="text-xs text-slate-500">{l.summary}</p>
                        </div>
                        {s.lessons.length > 1 && (
                          <button type="button" aria-label={`Remove lesson ${li + 1}`} className="mt-2 p-1 text-slate-500 hover:text-red-600" onClick={() => setSection(si, { lessons: s.lessons.filter((_, j) => j !== li) })}>
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {s.lessons.length < OUTLINE_LIMITS.maxLessonsPerSection && (
                    <button
                      type="button"
                      onClick={() => setSection(si, { lessons: [...s.lessons, { title: 'New lesson', summary: 'Describe what this lesson covers.', estimatedMinutes: 20, objectives: [] }] })}
                      className="ml-6 mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-mv-plum"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add lesson
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-slate-50 p-4 space-y-4">
              <div>
                <p className={labelClass}>Draft these activities for every lesson</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {GENERATABLE_TYPES.map((t) => (
                    <label key={t} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={types.has(t)}
                        onChange={(e) =>
                          setTypes((prev) => {
                            const next = new Set(prev)
                            if (e.target.checked) next.add(t)
                            else next.delete(t)
                            return next
                          })
                        }
                      />
                      <span>
                        <span className="font-medium text-slate-800">{t === 'ASSIGNMENT' ? 'Homework' : ACTIVITY_LABEL[t]}</span>
                        <span className="block text-xs text-slate-500">{TYPE_HINT[t]}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="sm:w-60">
                <label className={labelClass} htmlFor="ai-words">Words per lesson</label>
                <select id="ai-words" className={inputClass} value={words} onChange={(e) => setWords(Number(e.target.value))}>
                  <option value={500}>About 500 (short)</option>
                  <option value={800}>About 800</option>
                  <option value={1200}>About 1,200</option>
                  <option value={1800}>About 1,800 (long)</option>
                </select>
              </div>
              <p className="text-xs text-slate-500">
                {lessonCount} {lessonCount === 1 ? 'lesson' : 'lessons'} and {lessonCount * types.size} {lessonCount * types.size === 1 ? 'activity' : 'activities'} will be drafted in the background. You can watch progress in the builder and cancel at any time.
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                Cancel
              </button>
              <button type="button" onClick={() => void build()} disabled={busy || outline.title.trim().length < 3} className="inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Build this course
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function clamp(raw: string, min: number, max: number): number {
  const n = Number.parseInt(raw, 10)
  return Number.isInteger(n) ? Math.max(min, Math.min(max, n)) : min
}
