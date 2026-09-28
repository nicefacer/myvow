'use client'

/**
 * The course player: how a student experiences a course, and what the coach
 * sees in Preview. Every activity type is interactive here -- quizzes score,
 * videos pause at checkpoints, flashcards flip, worksheets print.
 *
 * Progress and answers are held in memory in this component. The optional
 * callbacks are how an enrolled-student page (Slice 11) persists them; Preview
 * passes none, so nothing a coach tries out is ever recorded.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Printer, RotateCcw, XCircle } from 'lucide-react'
import { RichTextView } from './RichTextView'
import { ACTIVITY_ICON } from './CourseOutline'
import { mediaUrl } from './builder-api'
import { parseActivityContent, type ActivityContent, type ActivityType, type Question } from '@/lib/course-builder/schemas'
import { isAnswerCorrect, scoreQuiz, type Answer } from '@/lib/course-builder/scoring'
import { formatMinutes } from '@/lib/course-builder/structure'
import type { BuilderActivity, BuilderCourse, BuilderLesson } from './types'

type Audience = 'student' | 'author'

export type PlayerCallbacks = {
  onActivityComplete?: (activityId: string, result?: { percent?: number; passed?: boolean }) => void
}

export function CoursePlayer({ course, audience = 'student', callbacks }: { course: BuilderCourse; audience?: Audience; callbacks?: PlayerCallbacks }) {
  const lessons = useMemo(() => course.sections.flatMap((s) => s.lessons.map((l) => ({ lesson: l, section: s }))), [course])
  const [index, setIndex] = useState(0)
  const [done, setDone] = useState<Set<string>>(new Set())
  const current = lessons[index]

  const complete = (activityId: string, result?: { percent?: number; passed?: boolean }) => {
    setDone((prev) => new Set(prev).add(activityId))
    callbacks?.onActivityComplete?.(activityId, result)
  }

  const totalActivities = lessons.reduce((n, l) => n + l.lesson.activities.length, 0)
  const pct = totalActivities === 0 ? 0 : Math.round((done.size * 100) / totalActivities)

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
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">{s.title}</p>
              <ul className="space-y-0.5">
                {s.lessons.map((l) => {
                  const i = lessons.findIndex((x) => x.lesson.id === l.id)
                  const finished = l.activities.length > 0 && l.activities.every((a) => done.has(a.id))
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

      <main className="min-w-0 space-y-6">
        <header className="rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{current.section.title}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{current.lesson.title}</h1>
          {current.lesson.summary && <p className="mt-2 text-slate-600">{current.lesson.summary}</p>}
          {current.lesson.estimatedMinutes > 0 && <p className="mt-2 text-xs text-slate-400">{formatMinutes(current.lesson.estimatedMinutes)}</p>}
        </header>

        <LessonActivities key={current.lesson.id} lesson={current.lesson} audience={audience} done={done} onComplete={complete} />

        <div className="flex items-center justify-between">
          <button type="button" disabled={index === 0} onClick={() => setIndex((i) => i - 1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40">
            <ChevronLeft className="w-4 h-4" /> Previous lesson
          </button>
          <button type="button" disabled={index === lessons.length - 1} onClick={() => setIndex((i) => i + 1)} className="inline-flex items-center gap-1 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
            Next lesson <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </main>
    </div>
  )
}

function LessonActivities({
  lesson,
  audience,
  done,
  onComplete,
}: {
  lesson: BuilderLesson
  audience: Audience
  done: Set<string>
  onComplete: (id: string, result?: { percent?: number; passed?: boolean }) => void
}) {
  if (lesson.activities.length === 0) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">This lesson has no activities yet.</div>
  }
  return (
    <>
      {lesson.activities.map((a) => (
        <ActivityCard key={a.id} activity={a} audience={audience} completed={done.has(a.id)} onComplete={(r) => onComplete(a.id, r)} />
      ))}
    </>
  )
}

function ActivityCard({
  activity,
  audience,
  completed,
  onComplete,
}: {
  activity: BuilderActivity
  audience: Audience
  completed: boolean
  onComplete: (result?: { percent?: number; passed?: boolean }) => void
}) {
  const parsed = parseActivityContent(activity.type as ActivityType, activity.content)
  const Icon = ACTIVITY_ICON[activity.type]
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6" aria-labelledby={`act-${activity.id}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={`act-${activity.id}`} className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Icon className="w-5 h-5 text-mv-rose" /> {activity.title}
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
        <ActivityBody type={activity.type} content={parsed.content} audience={audience} completed={completed} onComplete={onComplete} />
      )}
    </section>
  )
}

function MarkDone({ onClick, completed, label = 'Mark as done' }: { onClick: () => void; completed: boolean; label?: string }) {
  if (completed) return null
  return (
    <button type="button" onClick={onClick} className="mt-5 rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white hover:bg-mv-plum/90">
      {label}
    </button>
  )
}

function ActivityBody({
  type,
  content,
  audience,
  completed,
  onComplete,
}: {
  type: ActivityType
  content: unknown
  audience: Audience
  completed: boolean
  onComplete: (result?: { percent?: number; passed?: boolean }) => void
}) {
  switch (type) {
    case 'LESSON': {
      const c = content as ActivityContent['LESSON']
      return (
        <>
          <RichTextView doc={c.body} audience={audience} />
          <MarkDone completed={completed} onClick={() => onComplete()} />
        </>
      )
    }
    case 'VIDEO':
      return <VideoPlayer content={content as ActivityContent['VIDEO']} audience={audience} completed={completed} onComplete={onComplete} />
    case 'QUIZ':
      return <QuizPlayer content={content as ActivityContent['QUIZ']} onComplete={onComplete} />
    case 'REFLECTION':
      return <ReflectionPlayer content={content as ActivityContent['REFLECTION']} audience={audience} completed={completed} onComplete={onComplete} />
    case 'JOURNAL':
      return <JournalPlayer content={content as ActivityContent['JOURNAL']} audience={audience} completed={completed} onComplete={onComplete} />
    case 'WORKSHEET':
      return <WorksheetPlayer content={content as ActivityContent['WORKSHEET']} audience={audience} completed={completed} onComplete={onComplete} />
    case 'ASSIGNMENT':
      return <AssignmentPlayer content={content as ActivityContent['ASSIGNMENT']} audience={audience} completed={completed} onComplete={onComplete} />
    case 'FLASHCARDS':
      return <FlashcardsPlayer content={content as ActivityContent['FLASHCARDS']} completed={completed} onComplete={onComplete} />
  }
}

const fieldClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-mv-plum focus:outline-none focus:ring-2 focus:ring-mv-plum/15'

// --- Question -----------------------------------------------------------------

function QuestionView({
  q,
  answer,
  onAnswer,
  revealed,
}: {
  q: Question
  answer: Answer | undefined
  onAnswer: (a: Answer) => void
  revealed: boolean
}) {
  const correct = revealed ? isAnswerCorrect(q, answer) : null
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
          return (
            <label key={i} className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm cursor-pointer ${chosen ? 'border-mv-plum bg-mv-mist/60' : 'border-slate-200'} ${revealed && q.correct.includes(i) ? 'border-emerald-400 bg-emerald-50' : ''}`}>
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
        <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${correct ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
          {correct ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 shrink-0" />}
          <span>
            {correct ? 'Correct.' : q.kind === 'FILL_BLANK' ? `Not quite. Accepted: ${q.acceptedAnswers.join(', ')}.` : 'Not quite.'} {q.explanation}
          </span>
        </div>
      )}
    </fieldset>
  )
}

function QuizPlayer({ content, onComplete }: { content: ActivityContent['QUIZ']; onComplete: (r?: { percent?: number; passed?: boolean }) => void }) {
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [result, setResult] = useState<ReturnType<typeof scoreQuiz> | null>(null)
  const [seed, setSeed] = useState(0)
  const questions = useMemo(() => {
    if (!content.shuffleQuestions) return content.questions
    // Fisher-Yates with Math.random is fine here: order is presentation only.
    const list = [...content.questions]
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[list[i], list[j]] = [list[j], list[i]]
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, seed])

  if (questions.length === 0) return <p className="text-sm text-slate-500">This quiz has no questions yet.</p>
  const answeredAll = questions.every((q) => {
    const a = answers[q.id]
    return q.kind === 'FILL_BLANK' ? Boolean(a?.text?.trim()) : Boolean(a?.selected?.length)
  })

  return (
    <div className="space-y-6">
      {content.instructions && <p className="text-sm text-slate-600">{content.instructions}</p>}
      {questions.map((q, i) => (
        <div key={q.id} className="space-y-1">
          <p className="text-xs font-semibold text-slate-400">Question {i + 1} of {questions.length}</p>
          <QuestionView q={q} answer={answers[q.id]} revealed={result !== null} onAnswer={(a) => setAnswers((prev) => ({ ...prev, [q.id]: a }))} />
        </div>
      ))}
      {result ? (
        <div className={`rounded-xl p-4 ${result.passed ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
          <p className="font-bold">
            You scored {result.correct} of {result.total} ({result.percent}%). {result.passed ? 'You passed.' : `The pass mark is ${content.passMarkPct}%.`}
          </p>
          <button
            type="button"
            onClick={() => {
              setAnswers({})
              setResult(null)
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
          disabled={!answeredAll}
          onClick={() => {
            const r = scoreQuiz(content.questions, answers, content.passMarkPct)
            setResult(r)
            onComplete({ percent: r.percent, passed: r.passed })
          }}
          className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          Check answers
        </button>
      )}
    </div>
  )
}

// --- Video --------------------------------------------------------------------

function VideoPlayer({
  content,
  audience,
  completed,
  onComplete,
}: {
  content: ActivityContent['VIDEO']
  audience: Audience
  completed: boolean
  onComplete: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [asked, setAsked] = useState<Set<string>>(new Set())
  const [active, setActive] = useState<(typeof content.checkpoints)[number] | null>(null)
  const [answer, setAnswer] = useState<Answer | undefined>()
  const [revealed, setRevealed] = useState(false)
  const [showTranscript, setShowTranscript] = useState(false)
  const checkpoints = useMemo(() => [...content.checkpoints].sort((a, b) => a.atSeconds - b.atSeconds), [content.checkpoints])

  if (!content.mediaId) return <p className="text-sm text-slate-500">The video has not been uploaded yet.</p>

  return (
    <div className="space-y-4">
      <div className="relative">
        <video
          ref={video}
          src={mediaUrl(content.mediaId)}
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
              setRevealed(false)
            }
          }}
          onEnded={() => {
            if (!completed) onComplete()
          }}
        />
        {active && (
          <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/70 p-4">
            <div className="w-full max-w-lg rounded-xl bg-white p-5 space-y-3">
              <QuestionView q={active.question} answer={answer} revealed={revealed} onAnswer={setAnswer} />
              {revealed ? (
                <button type="button" onClick={() => { setActive(null); void video.current?.play() }} className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white">
                  Continue watching
                </button>
              ) : (
                <button type="button" onClick={() => setRevealed(true)} className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white">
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
      <MarkDone completed={completed} onClick={() => onComplete()} />
    </div>
  )
}

// --- Reflection, journal, worksheet, assignment ----------------------------------

function ReflectionPlayer({ content, audience, completed, onComplete }: { content: ActivityContent['REFLECTION']; audience: Audience; completed: boolean; onComplete: () => void }) {
  const [ratings, setRatings] = useState<Record<string, number>>({})
  return (
    <div className="space-y-5">
      {content.intro && <RichTextView doc={content.intro} audience={audience} />}
      {content.prompts.filter((p) => p.text.trim()).map((p) => (
        <div key={p.id}>
          <label className="block font-medium text-slate-900 mb-2" htmlFor={`r-${p.id}`}>
            {p.text}
          </label>
          <textarea id={`r-${p.id}`} className={fieldClass} rows={4} />
        </div>
      ))}
      {content.selfAssessment.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-slate-700">
            Rate each statement: 1 = {content.scaleMinLabel}, 5 = {content.scaleMaxLabel}
          </p>
          {content.selfAssessment.map((s) => (
            <div key={s.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm text-slate-800">{s.statement}</span>
              <div className="flex gap-1" role="radiogroup" aria-label={s.statement}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={ratings[s.id] === n}
                    onClick={() => setRatings((r) => ({ ...r, [s.id]: n }))}
                    className={`h-9 w-9 rounded-full border text-sm font-semibold ${ratings[s.id] === n ? 'border-mv-plum bg-mv-plum text-white' : 'border-slate-200 text-slate-600'}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <MarkDone completed={completed} onClick={() => onComplete()} label="Save my reflection" />
    </div>
  )
}

function JournalPlayer({ content, audience, completed, onComplete }: { content: ActivityContent['JOURNAL']; audience: Audience; completed: boolean; onComplete: () => void }) {
  return (
    <div className="space-y-5">
      <p className="text-xs text-slate-500">Your journal is private. Your coach never sees what you write here.</p>
      {content.intro && <RichTextView doc={content.intro} audience={audience} />}
      {content.prompts.filter((p) => p.text.trim()).map((p) => (
        <div key={p.id}>
          <label className="block font-medium text-slate-900 mb-2" htmlFor={`j-${p.id}`}>
            {p.text}
          </label>
          <textarea id={`j-${p.id}`} className={fieldClass} rows={5} />
        </div>
      ))}
      <MarkDone completed={completed} onClick={() => onComplete()} label="Save journal entry" />
    </div>
  )
}

function WorksheetPlayer({ content, audience, completed, onComplete }: { content: ActivityContent['WORKSHEET']; audience: Audience; completed: boolean; onComplete: () => void }) {
  const ref = useRef<HTMLDivElement>(null)

  function print() {
    const node = ref.current
    if (!node) return
    // Print only this worksheet: clone it into a dedicated print root that the
    // print stylesheet shows while hiding the rest of the page.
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
    <div className="space-y-5">
      <div ref={ref} className="space-y-5">
        {content.instructions && <RichTextView doc={content.instructions} audience={audience} />}
        {content.fields.map((f) => (
          <div key={f.id}>
            <p className="font-medium text-slate-900 mb-2">
              {f.label}
              {f.required && <span className="text-red-600"> *</span>}
            </p>
            {f.kind === 'SHORT_TEXT' && <input className={fieldClass} aria-label={f.label} />}
            {f.kind === 'LONG_TEXT' && <textarea className={fieldClass} rows={4} aria-label={f.label} />}
            {f.kind === 'CHECKLIST' && (
              <div className="space-y-1.5">
                {f.options.map((o, i) => (
                  <label key={i} className="flex items-center gap-2 text-sm text-slate-800">
                    <input type="checkbox" /> {o}
                  </label>
                ))}
              </div>
            )}
            {f.kind === 'SCALE' && (
              <div className="flex gap-3" role="radiogroup" aria-label={f.label}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n} className="flex items-center gap-1 text-sm">
                    <input type="radio" name={f.id} /> {n}
                  </label>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={print} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:border-mv-plum">
          <Printer className="w-4 h-4" /> Print worksheet
        </button>
        <MarkDone completed={completed} onClick={() => onComplete()} label="Save worksheet" />
      </div>
    </div>
  )
}

function AssignmentPlayer({ content, audience, completed, onComplete }: { content: ActivityContent['ASSIGNMENT']; audience: Audience; completed: boolean; onComplete: () => void }) {
  return (
    <div className="space-y-5">
      <RichTextView doc={content.instructions} audience={audience} />
      {content.dueDaysAfterEnrollment && <p className="text-sm text-slate-500">Due {content.dueDaysAfterEnrollment} days after you enrol.</p>}
      {content.submission !== 'FILE' && <textarea className={fieldClass} rows={6} aria-label="Your answer" />}
      {content.submission !== 'TEXT' && (
        <p className="text-sm text-slate-500">File submissions are uploaded from your student dashboard once you are enrolled.</p>
      )}
      <MarkDone completed={completed} onClick={() => onComplete()} label="Submit assignment" />
    </div>
  )
}

// --- Flashcards -------------------------------------------------------------------

function FlashcardsPlayer({ content, completed, onComplete }: { content: ActivityContent['FLASHCARDS']; completed: boolean; onComplete: () => void }) {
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
              if (!completed) onComplete()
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
