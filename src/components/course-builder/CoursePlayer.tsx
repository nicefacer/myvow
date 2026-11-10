'use client'

/**
 * The course player: what a student studies, and what a coach sees in Preview.
 *
 * Everything that must be decided or kept goes through a PlayerBackend:
 *   - Preview uses previewBackend(), which scores locally against the full
 *     content and records nothing;
 *   - an enrolled student uses studentBackend(), which asks the server to
 *     score quizzes and checkpoints (the answer key never reaches the
 *     browser) and saves progress and written answers.
 * The components below are identical in both modes.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Loader2, Lock, PartyPopper, Printer, RotateCcw, XCircle } from 'lucide-react'
import { RichTextView } from './RichTextView'
import { ACTIVITY_ICON } from './CourseOutline'
import { parseActivityContent, type ActivityContent, type ActivityType, type Question } from '@/lib/course-builder/schemas'
import { isAnswerCorrect, scoreQuiz, type Answer } from '@/lib/course-builder/scoring'
import { formatMinutes } from '@/lib/course-builder/structure'
import { toast } from '@/components/ui/use-toast'
import { CaptionedVideo } from '@/components/media/CaptionedVideo'

type Audience = 'student' | 'author'

export type PlayableActivity = { id: string; type: ActivityType; title: string; content?: unknown }
export type PlayableCourse = {
  title: string
  sections: {
    id: string
    title: string
    lessons: { id: string; title: string; summary: string | null; estimatedMinutes: number; activities: PlayableActivity[] }[]
  }[]
}

export type WrittenAnswers = {
  text: Record<string, string>
  ratings: Record<string, number>
  checks: Record<string, number[]>
  submission?: string
}

export type Solution = { correct: number[]; acceptedAnswers: string[]; explanation: string }
export type QuizOutcome = { correct: number; total: number; percent: number; passed: boolean; perQuestion: Record<string, boolean>; solutions: Record<string, Solution>; courseComplete?: boolean }
export type CheckpointOutcome = Solution & { isCorrect: boolean }
export type ActivityProgress = { scorePct: number | null; passed: boolean | null }

export interface PlayerBackend {
  completeActivity(activityId: string): Promise<{ courseComplete: boolean }>
  submitQuiz(activityId: string, answers: Record<string, Answer>): Promise<QuizOutcome>
  checkCheckpoint(activityId: string, questionId: string, answer: Answer): Promise<CheckpointOutcome>
  saveAnswers(activityId: string, answers: WrittenAnswers, complete: boolean): Promise<{ courseComplete: boolean }>
}

const solutionOf = (q: Question): Solution => ({ correct: q.correct, acceptedAnswers: q.acceptedAnswers, explanation: q.explanation })

/** Preview: full content in hand, scored locally, nothing recorded. */
export function previewBackend(course: PlayableCourse): PlayerBackend {
  const find = (id: string) => course.sections.flatMap((s) => s.lessons.flatMap((l) => l.activities)).find((a) => a.id === id)
  return {
    completeActivity: async () => ({ courseComplete: false }),
    saveAnswers: async () => ({ courseComplete: false }),
    async submitQuiz(activityId, answers) {
      const parsed = parseActivityContent('QUIZ', find(activityId)?.content)
      if (!parsed.ok) throw new Error('This quiz could not be scored.')
      const quiz = parsed.content as ActivityContent['QUIZ']
      const r = scoreQuiz(quiz.questions, answers, quiz.passMarkPct)
      return { ...r, solutions: Object.fromEntries(quiz.questions.map((q) => [q.id, solutionOf(q)])) }
    },
    async checkCheckpoint(activityId, questionId, answer) {
      const parsed = parseActivityContent('VIDEO', find(activityId)?.content)
      const cp = parsed.ok ? (parsed.content as ActivityContent['VIDEO']).checkpoints.find((c) => c.question.id === questionId) : undefined
      if (!cp) throw new Error('This question could not be checked.')
      return { isCorrect: isAnswerCorrect(cp.question, answer), ...solutionOf(cp.question) }
    },
  }
}

async function call<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Something went wrong.')
  return data as T
}

/** An enrolled student: the server scores and records. */
export function studentBackend(courseId: string): PlayerBackend {
  const base = `/api/learn/${courseId}/activities`
  return {
    completeActivity: (id) => call(`${base}/${id}/complete`, 'POST'),
    submitQuiz: (id, answers) => call(`${base}/${id}/quiz`, 'POST', { answers }),
    checkCheckpoint: (id, questionId, answer) => call(`${base}/${id}/checkpoint`, 'POST', { questionId, answer }),
    saveAnswers: (id, answers, complete) => call(`${base}/${id}/answers`, 'PUT', { answers, complete }),
  }
}

export function CoursePlayer({
  course,
  audience = 'student',
  backend,
  initialProgress = {},
  initialResponses = {},
  initiallyComplete = false,
}: {
  course: PlayableCourse
  audience?: Audience
  backend?: PlayerBackend
  initialProgress?: Record<string, ActivityProgress>
  initialResponses?: Record<string, unknown>
  initiallyComplete?: boolean
}) {
  const api = useMemo(() => backend ?? previewBackend(course), [backend, course])
  const lessons = useMemo(() => course.sections.flatMap((s) => s.lessons.map((l) => ({ lesson: l, section: s }))), [course])
  const allActivities = useMemo(() => lessons.flatMap((l) => l.lesson.activities), [lessons])
  const [progress, setProgress] = useState<Record<string, ActivityProgress>>(initialProgress)
  const [courseComplete, setCourseComplete] = useState(initiallyComplete)
  const [index, setIndex] = useState(() => {
    // Resume at the first lesson that still has something to do.
    const i = lessons.findIndex((l) => l.lesson.activities.some((a) => !isDone(a, initialProgress)))
    return i === -1 ? 0 : i
  })
  const current = lessons[index]

  function recordDone(activityId: string, p: ActivityProgress, complete?: boolean) {
    setProgress((prev) => ({ ...prev, [activityId]: p }))
    if (complete) setCourseComplete(true)
  }

  const doneCount = allActivities.filter((a) => isDone(a, progress)).length
  const pct = allActivities.length === 0 ? 0 : Math.round((doneCount * 100) / allActivities.length)

  if (lessons.length === 0) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">This course has no lessons yet.</div>
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <aside className="rounded-2xl border border-slate-200 bg-white p-4 lg:sticky lg:top-4 lg:self-start">
        <h2 className="font-bold text-slate-900 leading-snug">{course.title}</h2>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Course progress">
          <div className="h-full bg-mv-leaf transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1 text-xs text-slate-500">{pct}% complete</p>
        <nav className="mt-4 space-y-4" aria-label="Lessons">
          {course.sections.map((s) => (
            <div key={s.id}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{s.title}</p>
              <ul className="space-y-0.5">
                {s.lessons.map((l) => {
                  const i = lessons.findIndex((x) => x.lesson.id === l.id)
                  const finished = l.activities.length > 0 && l.activities.every((a) => isDone(a, progress))
                  return (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => setIndex(i)}
                        aria-current={i === index ? 'page' : undefined}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${i === index ? 'bg-mv-mist text-mv-plum font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}
                      >
                        {finished ? <CheckCircle2 className="w-4 h-4 text-mv-leaf shrink-0" /> : <Circle className="w-4 h-4 text-slate-300 shrink-0" />}
                        <span className="truncate">{l.title}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      <div className="min-w-0 space-y-6">
        {courseComplete && (
          <div className="flex items-center gap-3 rounded-2xl border border-mv-leaf/30 bg-mv-leaf/10 px-5 py-4 text-mv-forest">
            <PartyPopper className="w-6 h-6 shrink-0" />
            <p className="font-semibold">You have completed this course. Well done.</p>
          </div>
        )}
        <header className="rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{current.section.title}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{current.lesson.title}</h1>
          {current.lesson.summary && <p className="mt-2 text-slate-600">{current.lesson.summary}</p>}
          {current.lesson.estimatedMinutes > 0 && <p className="mt-2 text-xs text-slate-500">{formatMinutes(current.lesson.estimatedMinutes)}</p>}
        </header>

        {current.lesson.activities.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">This lesson has no activities yet.</div>
        ) : (
          current.lesson.activities.map((a) => (
            <ActivityCard
              key={a.id}
              activity={a}
              audience={audience}
              api={api}
              progress={progress[a.id]}
              savedAnswers={initialResponses[a.id]}
              onDone={(p, complete) => recordDone(a.id, p, complete)}
            />
          ))
        )}

        <div className="flex items-center justify-between">
          <button type="button" disabled={index === 0} onClick={() => setIndex((i) => i - 1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40">
            <ChevronLeft className="w-4 h-4" /> Previous lesson
          </button>
          <button type="button" disabled={index === lessons.length - 1} onClick={() => setIndex((i) => i + 1)} className="inline-flex items-center gap-1 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
            Next lesson <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

function isDone(a: PlayableActivity, progress: Record<string, ActivityProgress>): boolean {
  const p = progress[a.id]
  if (!p) return false
  return a.type !== 'QUIZ' || p.passed === true
}

type CardProps = {
  activity: PlayableActivity
  audience: Audience
  api: PlayerBackend
  progress: ActivityProgress | undefined
  savedAnswers: unknown
  onDone: (p: ActivityProgress, courseComplete?: boolean) => void
}

function ActivityCard({ activity, audience, api, progress, savedAnswers, onDone }: CardProps) {
  const parsed = parseActivityContent(activity.type, activity.content)
  const Icon = ACTIVITY_ICON[activity.type]
  const completed = Boolean(progress) && (activity.type !== 'QUIZ' || progress?.passed === true)
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6" aria-labelledby={`act-${activity.id}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={`act-${activity.id}`} className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Icon className="w-5 h-5 text-mv-rose-ink" /> {activity.title}
        </h2>
        {completed && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-mv-forest">
            <CheckCircle2 className="w-4 h-4" /> Done
          </span>
        )}
      </div>
      {!parsed.ok ? (
        <p className="text-sm text-red-600">This activity could not be displayed.</p>
      ) : (
        <ActivityBody activity={activity} content={parsed.content} audience={audience} api={api} completed={completed} progress={progress} savedAnswers={savedAnswers} onDone={onDone} />
      )}
    </section>
  )
}

function ActivityBody(props: Omit<CardProps, 'activity'> & { activity: PlayableActivity; content: unknown; completed: boolean }) {
  const { activity, content, audience, api, completed, onDone } = props
  const markDone = async () => {
    try {
      const r = await api.completeActivity(activity.id)
      onDone({ scorePct: null, passed: null }, r.courseComplete)
    } catch (err) {
      toast({ title: 'Could not save your progress', description: (err as Error).message, variant: 'destructive' })
    }
  }
  switch (activity.type) {
    case 'LESSON': {
      const c = content as ActivityContent['LESSON']
      return (
        <>
          <RichTextView doc={c.body} audience={audience} />
          <MarkDone completed={completed} onClick={markDone} />
        </>
      )
    }
    case 'VIDEO':
      return <VideoPlayer activityId={activity.id} content={content as ActivityContent['VIDEO']} audience={audience} api={api} completed={completed} onComplete={markDone} />
    case 'QUIZ':
      return <QuizPlayer activityId={activity.id} content={content as ActivityContent['QUIZ']} api={api} best={props.progress} onScored={(o) => onDone({ scorePct: o.percent, passed: o.passed }, o.courseComplete)} />
    case 'FLASHCARDS':
      return <FlashcardsPlayer content={content as ActivityContent['FLASHCARDS']} completed={completed} onComplete={markDone} />
    default:
      return (
        <WrittenActivity
          activityId={activity.id}
          type={activity.type}
          content={content}
          audience={audience}
          api={api}
          completed={completed}
          saved={props.savedAnswers}
          onSubmitted={(complete) => onDone({ scorePct: null, passed: null }, complete)}
        />
      )
  }
}

function MarkDone({ onClick, completed, label = 'Mark as done' }: { onClick: () => void | Promise<void>; completed: boolean; label?: string }) {
  const [busy, setBusy] = useState(false)
  if (completed) return null
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        try {
          await onClick()
        } finally {
          setBusy(false)
        }
      }}
      className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white hover:bg-mv-plum/90 disabled:opacity-50"
    >
      {busy && <Loader2 className="w-4 h-4 animate-spin" />} {label}
    </button>
  )
}

const fieldClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-mv-plum focus:outline-none focus:ring-2 focus:ring-mv-plum/15'

// --- Questions -----------------------------------------------------------------

function QuestionView({ q, answer, onAnswer, solution, isCorrect }: { q: Question; answer: Answer | undefined; onAnswer: (a: Answer) => void; solution?: Solution; isCorrect?: boolean }) {
  const revealed = solution !== undefined
  const options = q.kind === 'TRUE_FALSE' ? ['True', 'False'] : q.options
  return (
    <fieldset className="space-y-2">
      <legend className="font-medium text-slate-900 mb-2">{q.prompt}</legend>
      {q.kind === 'FILL_BLANK' ? (
        <input className={fieldClass} value={answer?.text ?? ''} disabled={revealed} onChange={(e) => onAnswer({ text: e.target.value })} aria-label="Your answer" />
      ) : (
        options.map((opt, i) => {
          const chosen = answer?.selected?.includes(i) ?? false
          const multi = q.kind === 'MULTI_SELECT'
          const right = revealed && solution.correct.includes(i)
          return (
            <label key={i} className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm cursor-pointer ${chosen ? 'border-mv-plum bg-mv-mist/60' : 'border-slate-200'} ${right ? 'border-emerald-400 bg-emerald-50' : ''}`}>
              <input
                type={multi ? 'checkbox' : 'radio'}
                name={q.id}
                checked={chosen}
                disabled={revealed}
                onChange={() => {
                  const current = answer?.selected ?? []
                  onAnswer({ selected: multi ? (chosen ? current.filter((x) => x !== i) : [...current, i]) : [i] })
                }}
              />
              {opt}
            </label>
          )
        })
      )}
      {revealed && (
        <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${isCorrect ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
          {isCorrect ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 shrink-0" />}
          <span>
            {isCorrect ? 'Correct.' : q.kind === 'FILL_BLANK' ? `Not quite. Accepted: ${solution.acceptedAnswers.join(', ')}.` : 'Not quite.'} {solution.explanation}
          </span>
        </div>
      )}
    </fieldset>
  )
}

function answered(q: Question, a: Answer | undefined): boolean {
  return q.kind === 'FILL_BLANK' ? Boolean(a?.text?.trim()) : Boolean(a?.selected?.length)
}

function QuizPlayer({ activityId, content, api, best, onScored }: { activityId: string; content: ActivityContent['QUIZ']; api: PlayerBackend; best?: ActivityProgress; onScored: (o: QuizOutcome) => void }) {
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [outcome, setOutcome] = useState<QuizOutcome | null>(null)
  const [busy, setBusy] = useState(false)
  const [seed, setSeed] = useState(0)
  const questions = useMemo(() => {
    if (!content.shuffleQuestions) return content.questions
    // Presentation order only; scoring is by question id.
    const list = [...content.questions]
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[list[i], list[j]] = [list[j], list[i]]
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, seed])

  if (questions.length === 0) return <p className="text-sm text-slate-500">This quiz has no questions yet.</p>
  const answeredAll = questions.every((q) => answered(q, answers[q.id]))

  return (
    <div className="space-y-6">
      {content.instructions && <p className="text-sm text-slate-600">{content.instructions}</p>}
      {best?.scorePct != null && !outcome && (
        <p className="text-sm text-slate-500">
          Your best score so far: {best.scorePct}%{best.passed ? ' (passed)' : ''}.
        </p>
      )}
      {questions.map((q, i) => (
        <div key={q.id} className="space-y-1">
          <p className="text-xs font-semibold text-slate-500">Question {i + 1} of {questions.length}</p>
          <QuestionView q={q} answer={answers[q.id]} solution={outcome?.solutions[q.id]} isCorrect={outcome?.perQuestion[q.id]} onAnswer={(a) => setAnswers((prev) => ({ ...prev, [q.id]: a }))} />
        </div>
      ))}
      {outcome ? (
        <div className={`rounded-xl p-4 ${outcome.passed ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
          <p className="font-bold">
            You scored {outcome.correct} of {outcome.total} ({outcome.percent}%). {outcome.passed ? 'You passed.' : `The pass mark is ${content.passMarkPct}%.`}
          </p>
          <button
            type="button"
            onClick={() => {
              setAnswers({})
              setOutcome(null)
              setSeed((s) => s + 1)
            }}
            className="mt-2 inline-flex items-center gap-1 text-sm font-semibold underline"
          >
            <RotateCcw className="w-4 h-4" /> Try again
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={!answeredAll || busy}
          onClick={async () => {
            setBusy(true)
            try {
              const o = await api.submitQuiz(activityId, answers)
              setOutcome(o)
              onScored(o)
            } catch (err) {
              toast({ title: 'Could not check your answers', description: (err as Error).message, variant: 'destructive' })
            } finally {
              setBusy(false)
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Check answers
        </button>
      )}
    </div>
  )
}

// --- Video ------------------------------------------------------------------------

function VideoPlayer({ activityId, content, audience, api, completed, onComplete }: { activityId: string; content: ActivityContent['VIDEO']; audience: Audience; api: PlayerBackend; completed: boolean; onComplete: () => void | Promise<void> }) {
  const video = useRef<HTMLVideoElement>(null)
  const [asked, setAsked] = useState<Set<string>>(new Set())
  const [active, setActive] = useState<(typeof content.checkpoints)[number] | null>(null)
  const [answer, setAnswer] = useState<Answer | undefined>()
  const [result, setResult] = useState<CheckpointOutcome | null>(null)
  const [showTranscript, setShowTranscript] = useState(false)
  const checkpoints = useMemo(() => [...content.checkpoints].sort((a, b) => a.atSeconds - b.atSeconds), [content.checkpoints])

  if (!content.mediaId) return <p className="text-sm text-slate-500">The video has not been uploaded yet.</p>

  return (
    <div className="space-y-4">
      <div className="relative">
        <CaptionedVideo
          ref={video}
          mediaId={content.mediaId}
          controls
          preload="metadata"
          controlsList="nodownload"
          className="w-full rounded-xl bg-black"
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime
            const next = checkpoints.find((c) => !asked.has(c.id) && t >= c.atSeconds)
            if (next) {
              e.currentTarget.pause()
              setAsked((prev) => new Set(prev).add(next.id))
              setActive(next)
              setAnswer(undefined)
              setResult(null)
            }
          }}
          onEnded={() => {
            if (!completed) void onComplete()
          }}
        />
        {active && (
          <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/70 p-4">
            <div className="w-full max-w-lg rounded-xl bg-white p-5 space-y-3">
              <QuestionView q={active.question} answer={answer} solution={result ?? undefined} isCorrect={result?.isCorrect} onAnswer={setAnswer} />
              {result ? (
                <button type="button" onClick={() => { setActive(null); void video.current?.play() }} className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white">
                  Continue watching
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!answered(active.question, answer)}
                  onClick={async () => {
                    try {
                      setResult(await api.checkCheckpoint(activityId, active.question.id, answer ?? {}))
                    } catch (err) {
                      toast({ title: 'Could not check that', description: (err as Error).message, variant: 'destructive' })
                    }
                  }}
                  className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                >
                  Check
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {content.notes && <RichTextView doc={content.notes} audience={audience} />}
      {content.transcript && (
        <div>
          <button type="button" onClick={() => setShowTranscript((s) => !s)} className="text-sm font-semibold text-mv-plum hover:underline" aria-expanded={showTranscript}>
            {showTranscript ? 'Hide transcript' : 'Show transcript'}
          </button>
          {showTranscript && <p className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm text-slate-700">{content.transcript}</p>}
        </div>
      )}
      <MarkDone completed={completed} onClick={onComplete} />
    </div>
  )
}

// --- Written activities: reflection, journal, worksheet, assignment ------------------

const EMPTY: WrittenAnswers = { text: {}, ratings: {}, checks: {} }

function asWritten(saved: unknown): WrittenAnswers {
  if (!saved || typeof saved !== 'object') return EMPTY
  const s = saved as Partial<WrittenAnswers>
  return { text: s.text ?? {}, ratings: s.ratings ?? {}, checks: s.checks ?? {}, submission: s.submission }
}

const WRITTEN_COPY: Partial<Record<ActivityType, { privacy: string; submit: string }>> = {
  REFLECTION: { privacy: 'Your reflections are private. Your coach does not see them.', submit: 'Save my reflection' },
  JOURNAL: { privacy: 'Your journal is private. Your coach never sees what you write here.', submit: 'Save journal entry' },
  WORKSHEET: { privacy: 'Your worksheet answers are private. Your coach does not see them.', submit: 'Save worksheet' },
  ASSIGNMENT: { privacy: 'Your coach will see what you submit for this assignment.', submit: 'Submit assignment' },
}

function WrittenActivity({ activityId, type, content, audience, api, completed, saved, onSubmitted }: {
  activityId: string
  type: ActivityType
  content: unknown
  audience: Audience
  api: PlayerBackend
  completed: boolean
  saved: unknown
  onSubmitted: (courseComplete: boolean) => void
}) {
  const [answers, setAnswers] = useState<WrittenAnswers>(() => asWritten(saved))
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [submitting, setSubmitting] = useState(false)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(answers)
  latest.current = answers

  // Draft answers save themselves a moment after the student stops typing.
  function update(next: WrittenAnswers) {
    setAnswers(next)
    dirty.current = true
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      setStatus('saving')
      try {
        await api.saveAnswers(activityId, latest.current, false)
        dirty.current = false
        setStatus('saved')
      } catch {
        setStatus('error')
      }
    }, 1500)
  }
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const setText = (id: string, v: string) => update({ ...answers, text: { ...answers.text, [id]: v } })
  const setRating = (id: string, v: number) => update({ ...answers, ratings: { ...answers.ratings, [id]: v } })
  const toggleCheck = (id: string, i: number) => {
    const cur = answers.checks[id] ?? []
    update({ ...answers, checks: { ...answers.checks, [id]: cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort((a, b) => a - b) } })
  }

  async function submit() {
    if (timer.current) clearTimeout(timer.current)
    setSubmitting(true)
    try {
      const r = await api.saveAnswers(activityId, answers, true)
      dirty.current = false
      setStatus('saved')
      onSubmitted(r.courseComplete)
    } catch (err) {
      toast({ title: 'Could not save', description: (err as Error).message, variant: 'destructive' })
    } finally {
      setSubmitting(false)
    }
  }

  const copy = WRITTEN_COPY[type]
  const printRef = useRef<HTMLDivElement>(null)

  return (
    <div className="space-y-5">
      {copy && (
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <Lock className="w-3.5 h-3.5" /> {copy.privacy}
        </p>
      )}
      <div ref={printRef} className="space-y-5">
        {type === 'REFLECTION' && <ReflectionFields content={content as ActivityContent['REFLECTION']} audience={audience} answers={answers} setText={setText} setRating={setRating} />}
        {type === 'JOURNAL' && <PromptFields intro={(content as ActivityContent['JOURNAL']).intro} prompts={(content as ActivityContent['JOURNAL']).prompts} audience={audience} answers={answers} setText={setText} rows={5} />}
        {type === 'WORKSHEET' && <WorksheetFields content={content as ActivityContent['WORKSHEET']} audience={audience} answers={answers} setText={setText} setRating={setRating} toggleCheck={toggleCheck} />}
        {type === 'ASSIGNMENT' && (
          <>
            <RichTextView doc={(content as ActivityContent['ASSIGNMENT']).instructions} audience={audience} />
            {(content as ActivityContent['ASSIGNMENT']).dueDaysAfterEnrollment && (
              <p className="text-sm text-slate-500">Due {(content as ActivityContent['ASSIGNMENT']).dueDaysAfterEnrollment} days after you enrol.</p>
            )}
            <textarea className={fieldClass} rows={8} aria-label="Your assignment" value={answers.submission ?? ''} onChange={(e) => update({ ...answers, submission: e.target.value })} />
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {type === 'WORKSHEET' && <PrintButton target={printRef} />}
        <button type="button" disabled={submitting} onClick={() => void submit()} className="inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {submitting && <Loader2 className="w-4 h-4 animate-spin" />} {completed ? 'Save changes' : copy?.submit ?? 'Save'}
        </button>
        <span className="text-xs text-slate-500" aria-live="polite">
          {status === 'saving' ? 'Saving draft...' : status === 'saved' ? 'Draft saved' : status === 'error' ? 'Draft not saved -- check your connection' : ''}
        </span>
      </div>
    </div>
  )
}

function PromptFields({ intro, prompts, audience, answers, setText, rows }: { intro?: ActivityContent['JOURNAL']['intro']; prompts: { id: string; text: string }[]; audience: Audience; answers: WrittenAnswers; setText: (id: string, v: string) => void; rows: number }) {
  return (
    <>
      {intro && <RichTextView doc={intro} audience={audience} />}
      {prompts.filter((p) => p.text.trim()).map((p) => (
        <div key={p.id}>
          <label className="block font-medium text-slate-900 mb-2" htmlFor={`w-${p.id}`}>
            {p.text}
          </label>
          <textarea id={`w-${p.id}`} className={fieldClass} rows={rows} value={answers.text[p.id] ?? ''} onChange={(e) => setText(p.id, e.target.value)} />
        </div>
      ))}
    </>
  )
}

function ReflectionFields({ content, audience, answers, setText, setRating }: { content: ActivityContent['REFLECTION']; audience: Audience; answers: WrittenAnswers; setText: (id: string, v: string) => void; setRating: (id: string, v: number) => void }) {
  return (
    <>
      <PromptFields intro={content.intro} prompts={content.prompts} audience={audience} answers={answers} setText={setText} rows={4} />
      {content.selfAssessment.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-slate-700">
            Rate each statement: 1 = {content.scaleMinLabel}, 5 = {content.scaleMaxLabel}
          </p>
          {content.selfAssessment.map((s) => (
            <div key={s.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm text-slate-800">{s.statement}</span>
              <Scale id={s.id} label={s.statement} value={answers.ratings[s.id]} onChange={(v) => setRating(s.id, v)} />
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function Scale({ id, label, value, onChange }: { id: string; label: string; value: number | undefined; onChange: (v: number) => void }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label={label} id={`scale-${id}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          onClick={() => onChange(n)}
          className={`h-9 w-9 rounded-full border text-sm font-semibold ${value === n ? 'border-mv-plum bg-mv-plum text-white' : 'border-slate-200 text-slate-600'}`}
        >
          {n}
        </button>
      ))}
    </div>
  )
}

function WorksheetFields({ content, audience, answers, setText, setRating, toggleCheck }: { content: ActivityContent['WORKSHEET']; audience: Audience; answers: WrittenAnswers; setText: (id: string, v: string) => void; setRating: (id: string, v: number) => void; toggleCheck: (id: string, i: number) => void }) {
  return (
    <>
      {content.instructions && <RichTextView doc={content.instructions} audience={audience} />}
      {content.fields.map((f) => (
        <div key={f.id}>
          <p className="font-medium text-slate-900 mb-2" id={`f-${f.id}`}>
            {f.label}
            {f.required && <span className="text-red-600"> *</span>}
          </p>
          {f.kind === 'SHORT_TEXT' && <input className={fieldClass} aria-labelledby={`f-${f.id}`} value={answers.text[f.id] ?? ''} onChange={(e) => setText(f.id, e.target.value)} />}
          {f.kind === 'LONG_TEXT' && <textarea className={fieldClass} rows={4} aria-labelledby={`f-${f.id}`} value={answers.text[f.id] ?? ''} onChange={(e) => setText(f.id, e.target.value)} />}
          {f.kind === 'CHECKLIST' && (
            <div className="space-y-1.5">
              {f.options.map((o, i) => (
                <label key={i} className="flex items-center gap-2 text-sm text-slate-800">
                  <input type="checkbox" checked={(answers.checks[f.id] ?? []).includes(i)} onChange={() => toggleCheck(f.id, i)} /> {o}
                </label>
              ))}
            </div>
          )}
          {f.kind === 'SCALE' && <Scale id={f.id} label={f.label} value={answers.ratings[f.id]} onChange={(v) => setRating(f.id, v)} />}
        </div>
      ))}
    </>
  )
}

function PrintButton({ target }: { target: React.RefObject<HTMLDivElement | null> }) {
  function print() {
    const node = target.current
    if (!node) return
    // Print only this worksheet: clone it into a print root that the print
    // stylesheet shows while hiding the rest of the page.
    const root = document.createElement('div')
    root.id = 'worksheet-print-root'
    root.appendChild(node.cloneNode(true))
    document.body.appendChild(root)
    const cleanup = () => {
      root.remove()
      window.removeEventListener('afterprint', cleanup)
    }
    window.addEventListener('afterprint', cleanup)
    window.print()
  }
  return (
    <button type="button" onClick={print} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:border-mv-plum">
      <Printer className="w-4 h-4" /> Print worksheet
    </button>
  )
}

// --- Flashcards -------------------------------------------------------------------

function FlashcardsPlayer({ content, completed, onComplete }: { content: ActivityContent['FLASHCARDS']; completed: boolean; onComplete: () => void | Promise<void> }) {
  const [i, setI] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const cards = content.cards
  if (cards.length === 0) return <p className="text-sm text-slate-500">No cards yet.</p>
  const card = cards[i]
  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        aria-label={flipped ? 'Show front' : 'Show back'}
        className="flex min-h-[180px] w-full items-center justify-center rounded-2xl border-2 border-mv-plum/20 bg-mv-mist-soft p-8 text-center text-lg font-medium text-slate-900"
      >
        {flipped ? card.back : card.front}
      </button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" disabled={i === 0} onClick={() => { setI(i - 1); setFlipped(false) }} className="inline-flex items-center gap-1 text-slate-700 disabled:opacity-40">
          <ChevronLeft className="w-4 h-4" /> Previous
        </button>
        <span className="text-slate-500">
          Card {i + 1} of {cards.length} -- tap to flip
        </span>
        <button
          type="button"
          onClick={() => {
            if (i === cards.length - 1) {
              if (!completed) void onComplete()
            } else {
              setI(i + 1)
              setFlipped(false)
            }
          }}
          className="inline-flex items-center gap-1 font-semibold text-mv-plum"
        >
          {i === cards.length - 1 ? 'Finish' : 'Next'} <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}
