'use client'

/**
 * One editor per activity type. Each takes the current body and reports a
 * complete new body through onChange; the builder autosaves it and the
 * server validates it against src/lib/course-builder/schemas.ts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CheckCircle2, Circle, Film, Loader2, Plus, Square, CheckSquare, Trash2 } from 'lucide-react'
import { RichTextEditor } from './RichTextEditor'
import { uploadMedia } from './builder-api'
import { itemId } from '@/lib/course-builder/ids'
import type { ActivityContent, ActivityType, Question, QuestionKind } from '@/lib/course-builder/schemas'
import { questionGaps } from '@/lib/course-builder/readiness'
import { toast } from '@/components/ui/use-toast'
import { CaptionedVideo } from '@/components/media/CaptionedVideo'
import { CaptionUploader } from '@/components/media/CaptionUploader'

type EditorProps<T extends ActivityType> = {
  content: ActivityContent[T]
  onChange: (next: ActivityContent[T]) => void
  courseId: string
  readOnly: boolean
}

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-mv-plum focus:outline-none focus:ring-2 focus:ring-mv-plum/15 disabled:bg-slate-50'
const labelClass = 'block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5'

function move<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

function RowActions({
  index,
  count,
  onMove,
  onRemove,
  readOnly,
  label,
}: {
  index: number
  count: number
  onMove: (delta: number) => void
  onRemove: () => void
  readOnly: boolean
  label: string
}) {
  if (readOnly) return null
  return (
    <div className="flex items-center gap-1 shrink-0">
      <button type="button" className="p-1 text-slate-500 hover:text-slate-700 disabled:opacity-30" disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move ${label} up`}>
        <ArrowUp className="w-4 h-4" />
      </button>
      <button type="button" className="p-1 text-slate-500 hover:text-slate-700 disabled:opacity-30" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`Move ${label} down`}>
        <ArrowDown className="w-4 h-4" />
      </button>
      <button type="button" className="p-1 text-slate-500 hover:text-red-600" onClick={onRemove} aria-label={`Remove ${label}`}>
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  )
}

function AddButton({ onClick, children, disabled }: { onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 hover:border-mv-plum hover:text-mv-plum disabled:opacity-40"
    >
      <Plus className="w-4 h-4" /> {children}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Questions (quiz and video checkpoints)
// ---------------------------------------------------------------------------

const KIND_LABEL: Record<QuestionKind, string> = {
  MULTIPLE_CHOICE: 'Multiple choice (one answer)',
  MULTI_SELECT: 'Multiple choice (several answers)',
  TRUE_FALSE: 'True or false',
  FILL_BLANK: 'Fill in the blank',
}

export function newQuestion(kind: QuestionKind = 'MULTIPLE_CHOICE'): Question {
  return {
    id: itemId(),
    kind,
    prompt: '',
    options: kind === 'MULTIPLE_CHOICE' || kind === 'MULTI_SELECT' ? ['', ''] : [],
    correct: [],
    acceptedAnswers: kind === 'FILL_BLANK' ? [''] : [],
    explanation: '',
  }
}

export function QuestionEditor({ question, onChange, readOnly }: { question: Question; onChange: (q: Question) => void; readOnly: boolean }) {
  const q = question
  const set = (patch: Partial<Question>) => onChange({ ...q, ...patch })
  const gaps = questionGaps(q)
  const uid = useId()

  function changeKind(kind: QuestionKind) {
    const base = newQuestion(kind)
    onChange({ ...base, id: q.id, prompt: q.prompt, explanation: q.explanation })
  }

  function toggleCorrect(i: number) {
    if (q.kind === 'MULTI_SELECT') {
      set({ correct: q.correct.includes(i) ? q.correct.filter((c) => c !== i) : [...q.correct, i].sort() })
    } else {
      set({ correct: [i] })
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
        <div>
          <label className={labelClass} htmlFor={`${uid}-prompt`}>Question</label>
          <textarea id={`${uid}-prompt`} className={inputClass} rows={2} value={q.prompt} maxLength={1000} disabled={readOnly} onChange={(e) => set({ prompt: e.target.value })} />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${uid}-kind`}>Type</label>
          <select id={`${uid}-kind`} className={inputClass} value={q.kind} disabled={readOnly} onChange={(e) => changeKind(e.target.value as QuestionKind)}>
            {(Object.keys(KIND_LABEL) as QuestionKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {(q.kind === 'MULTIPLE_CHOICE' || q.kind === 'MULTI_SELECT') && (
        <div className="space-y-2">
          <p className={labelClass}>Answers -- tick the correct {q.kind === 'MULTI_SELECT' ? 'ones' : 'one'}</p>
          {q.options.map((opt, i) => {
            const correct = q.correct.includes(i)
            const Icon = q.kind === 'MULTI_SELECT' ? (correct ? CheckSquare : Square) : correct ? CheckCircle2 : Circle
            return (
              <div key={i} className="flex items-center gap-2">
                <button type="button" disabled={readOnly} onClick={() => toggleCorrect(i)} aria-label={correct ? 'Correct answer' : 'Mark as correct'} className={correct ? 'text-emerald-600' : 'text-slate-300 hover:text-slate-500'}>
                  <Icon className="w-5 h-5" />
                </button>
                <input className={inputClass} value={opt} maxLength={300} disabled={readOnly} placeholder={`Answer ${i + 1}`} aria-label={`Answer ${i + 1}`} onChange={(e) => set({ options: q.options.map((o, j) => (j === i ? e.target.value : o)) })} />
                {!readOnly && q.options.length > 2 && (
                  <button
                    type="button"
                    className="p-1 text-slate-500 hover:text-red-600"
                    aria-label="Remove answer"
                    onClick={() =>
                      set({
                        options: q.options.filter((_, j) => j !== i),
                        correct: q.correct.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c)),
                      })
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            )
          })}
          {!readOnly && q.options.length < 8 && <AddButton onClick={() => set({ options: [...q.options, ''] })}>Add answer</AddButton>}
        </div>
      )}

      {q.kind === 'TRUE_FALSE' && (
        <div className="flex gap-2">
          {['True', 'False'].map((label, i) => (
            <button
              key={label}
              type="button"
              disabled={readOnly}
              onClick={() => set({ correct: [i] })}
              className={`rounded-lg border px-4 py-2 text-sm font-medium ${q.correct[0] === i ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-600'}`}
            >
              {label} is correct
            </button>
          ))}
        </div>
      )}

      {q.kind === 'FILL_BLANK' && (
        <div className="space-y-2">
          <p className={labelClass}>Accepted answers (not case-sensitive)</p>
          {q.acceptedAnswers.map((a, i) => (
            <div key={i} className="flex items-center gap-2">
              <input className={inputClass} value={a} maxLength={200} disabled={readOnly} aria-label={`Accepted answer ${i + 1}`} onChange={(e) => set({ acceptedAnswers: q.acceptedAnswers.map((x, j) => (j === i ? e.target.value : x)) })} />
              {!readOnly && q.acceptedAnswers.length > 1 && (
                <button type="button" className="p-1 text-slate-500 hover:text-red-600" aria-label="Remove accepted answer" onClick={() => set({ acceptedAnswers: q.acceptedAnswers.filter((_, j) => j !== i) })}>
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          {!readOnly && q.acceptedAnswers.length < 10 && <AddButton onClick={() => set({ acceptedAnswers: [...q.acceptedAnswers, ''] })}>Add another accepted answer</AddButton>}
        </div>
      )}

      <div>
        <label className={labelClass} htmlFor={`${uid}-explanation`}>Explanation shown after answering (optional)</label>
        <textarea id={`${uid}-explanation`} className={inputClass} rows={2} maxLength={2000} value={q.explanation} disabled={readOnly} onChange={(e) => set({ explanation: e.target.value })} />
      </div>

      {gaps.length > 0 && (
        <ul className="text-xs text-amber-700 space-y-0.5">
          {gaps.map((g) => (
            <li key={g}>Still needed: {g}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Per-type editors
// ---------------------------------------------------------------------------

export function LessonEditor({ content, onChange, courseId, readOnly }: EditorProps<'LESSON'>) {
  return (
    <RichTextEditor
      value={content.body}
      onChange={(body) => onChange({ ...content, body })}
      courseId={courseId}
      readOnly={readOnly}
      minHeightClass="min-h-[420px]"
      placeholder="Lesson content"
    />
  )
}

export function QuizEditor({ content, onChange, readOnly }: EditorProps<'QUIZ'>) {
  const set = (patch: Partial<ActivityContent['QUIZ']>) => onChange({ ...content, ...patch })
  const uid = useId()
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto] items-end">
        <div>
          <label className={labelClass} htmlFor={`${uid}-instructions`}>Instructions</label>
          <input aria-label="Instructions" id={`${uid}-instructions`} className={inputClass} value={content.instructions} maxLength={2000} disabled={readOnly} onChange={(e) => set({ instructions: e.target.value })} placeholder="e.g. Answer these questions to check your understanding." />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${uid}-pass`}>Pass mark %</label>
          <input
            id={`${uid}-pass`}
            className={inputClass}
            type="number"
            min={0}
            max={100}
            value={content.passMarkPct}
            disabled={readOnly}
            onChange={(e) => set({ passMarkPct: Math.max(0, Math.min(100, Number.parseInt(e.target.value || '0', 10))) })}
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 pb-2">
          <input type="checkbox" checked={content.shuffleQuestions} disabled={readOnly} onChange={(e) => set({ shuffleQuestions: e.target.checked })} /> Shuffle questions
        </label>
      </div>

      {content.questions.map((q, i) => (
        <div key={q.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-bold text-slate-700">Question {i + 1}</span>
            <RowActions
              index={i}
              count={content.questions.length}
              label={`question ${i + 1}`}
              readOnly={readOnly}
              onMove={(d) => set({ questions: move(content.questions, i, d) })}
              onRemove={() => set({ questions: content.questions.filter((_, j) => j !== i) })}
            />
          </div>
          <QuestionEditor question={q} readOnly={readOnly} onChange={(nq) => set({ questions: content.questions.map((x, j) => (j === i ? nq : x)) })} />
        </div>
      ))}
      {!readOnly && content.questions.length < 100 && <AddButton onClick={() => set({ questions: [...content.questions, newQuestion()] })}>Add question</AddButton>}
    </div>
  )
}

function PromptListEditor({
  prompts,
  onChange,
  readOnly,
  noun,
}: {
  prompts: { id: string; text: string }[]
  onChange: (next: { id: string; text: string }[]) => void
  readOnly: boolean
  noun: string
}) {
  return (
    <div className="space-y-2">
      {prompts.map((p, i) => (
        <div key={p.id} className="flex items-start gap-2">
          <span className="mt-2 w-6 text-right text-sm font-semibold text-slate-500">{i + 1}.</span>
          <textarea className={inputClass} rows={2} maxLength={1000} value={p.text} disabled={readOnly} aria-label={`${noun} ${i + 1}`} onChange={(e) => onChange(prompts.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} placeholder={`Write a ${noun}...`} />
          <RowActions index={i} count={prompts.length} label={noun} readOnly={readOnly} onMove={(d) => onChange(move(prompts, i, d))} onRemove={() => onChange(prompts.filter((_, j) => j !== i))} />
        </div>
      ))}
      {!readOnly && prompts.length < 20 && <AddButton onClick={() => onChange([...prompts, { id: itemId(), text: '' }])}>Add {noun}</AddButton>}
    </div>
  )
}

export function ReflectionEditor({ content, onChange, courseId, readOnly }: EditorProps<'REFLECTION'>) {
  const set = (patch: Partial<ActivityContent['REFLECTION']>) => onChange({ ...content, ...patch })
  return (
    <div className="space-y-6">
      <div>
        <p className={labelClass}>Introduction (optional)</p>
        <RichTextEditor value={content.intro} onChange={(intro) => set({ intro })} courseId={courseId} readOnly={readOnly} allowMedia={false} minHeightClass="min-h-[100px]" />
      </div>
      <div>
        <p className={labelClass}>Reflection questions</p>
        <PromptListEditor prompts={content.prompts} onChange={(prompts) => set({ prompts })} readOnly={readOnly} noun="reflection question" />
      </div>
      <div>
        <p className={labelClass}>Self-assessment statements (rated 1 to 5)</p>
        <div className="grid gap-3 sm:grid-cols-2 mb-3">
          <input className={inputClass} value={content.scaleMinLabel} maxLength={40} disabled={readOnly} onChange={(e) => set({ scaleMinLabel: e.target.value })} aria-label="Label for 1" />
          <input className={inputClass} value={content.scaleMaxLabel} maxLength={40} disabled={readOnly} onChange={(e) => set({ scaleMaxLabel: e.target.value })} aria-label="Label for 5" />
        </div>
        <PromptListEditor
          prompts={content.selfAssessment.map((s) => ({ id: s.id, text: s.statement }))}
          onChange={(list) => set({ selfAssessment: list.map((x) => ({ id: x.id, statement: x.text.slice(0, 300) })) })}
          readOnly={readOnly}
          noun="statement"
        />
      </div>
    </div>
  )
}

export function JournalEditor({ content, onChange, courseId, readOnly }: EditorProps<'JOURNAL'>) {
  const set = (patch: Partial<ActivityContent['JOURNAL']>) => onChange({ ...content, ...patch })
  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-500">Journal entries are private to each student. You will never see what they write.</p>
      <div>
        <p className={labelClass}>Introduction (optional)</p>
        <RichTextEditor value={content.intro} onChange={(intro) => set({ intro })} courseId={courseId} readOnly={readOnly} allowMedia={false} minHeightClass="min-h-[100px]" />
      </div>
      <div>
        <p className={labelClass}>Journal prompts</p>
        <PromptListEditor prompts={content.prompts} onChange={(prompts) => set({ prompts })} readOnly={readOnly} noun="journal prompt" />
      </div>
    </div>
  )
}

const FIELD_KIND_LABEL = { SHORT_TEXT: 'Short answer', LONG_TEXT: 'Long answer', CHECKLIST: 'Checklist', SCALE: 'Scale 1 to 5' } as const

export function WorksheetEditor({ content, onChange, courseId, readOnly }: EditorProps<'WORKSHEET'>) {
  const set = (patch: Partial<ActivityContent['WORKSHEET']>) => onChange({ ...content, ...patch })
  const fields = content.fields
  const setField = (i: number, patch: Partial<(typeof fields)[number]>) => set({ fields: fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) })
  return (
    <div className="space-y-6">
      <div>
        <p className={labelClass}>Instructions</p>
        <RichTextEditor value={content.instructions} onChange={(instructions) => set({ instructions })} courseId={courseId} readOnly={readOnly} allowMedia={false} minHeightClass="min-h-[100px]" />
      </div>
      <div className="space-y-3">
        <p className={labelClass}>Fields</p>
        {fields.map((f, i) => (
          <div key={f.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
            <div className="flex items-start gap-2">
               <input className={inputClass} value={f.label} maxLength={300} disabled={readOnly} placeholder="Field label" aria-label={`Field ${i + 1} label`} onChange={(e) => setField(i, { label: e.target.value })} />
              <select aria-label={`Field ${i + 1} type`} className={`${inputClass} w-44`} value={f.kind} disabled={readOnly} onChange={(e) => setField(i, { kind: e.target.value as keyof typeof FIELD_KIND_LABEL, options: e.target.value === 'CHECKLIST' ? (f.options.length ? f.options : ['']) : [] })}>
                {Object.entries(FIELD_KIND_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <RowActions index={i} count={fields.length} label="field" readOnly={readOnly} onMove={(d) => set({ fields: move(fields, i, d) })} onRemove={() => set({ fields: fields.filter((_, j) => j !== i) })} />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={f.required} disabled={readOnly} onChange={(e) => setField(i, { required: e.target.checked })} /> Required
            </label>
            {f.kind === 'CHECKLIST' && (
              <div className="space-y-1.5 pl-2">
                {f.options.map((o, oi) => (
                  <div key={oi} className="flex items-center gap-2">
                    <Square className="w-4 h-4 text-slate-300" />
                    <input aria-label={`Checklist item ${oi + 1}`} className={inputClass} value={o} maxLength={200} disabled={readOnly} onChange={(e) => setField(i, { options: f.options.map((x, j) => (j === oi ? e.target.value : x)) })} />
                    {!readOnly && (
                      <button type="button" className="p-1 text-slate-500 hover:text-red-600" aria-label="Remove item" onClick={() => setField(i, { options: f.options.filter((_, j) => j !== oi) })}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
                {!readOnly && f.options.length < 20 && <AddButton onClick={() => setField(i, { options: [...f.options, ''] })}>Add item</AddButton>}
              </div>
            )}
          </div>
        ))}
        {!readOnly && fields.length < 50 && (
          <AddButton onClick={() => set({ fields: [...fields, { id: itemId(), label: '', kind: 'LONG_TEXT', options: [], required: false }] })}>Add field</AddButton>
        )}
      </div>
    </div>
  )
}

export function AssignmentEditor({ content, onChange, courseId, readOnly }: EditorProps<'ASSIGNMENT'>) {
  const set = (patch: Partial<ActivityContent['ASSIGNMENT']>) => onChange({ ...content, ...patch })
  const uid = useId()
  return (
    <div className="space-y-5">
      <div>
        <p className={labelClass}>Instructions</p>
        <RichTextEditor value={content.instructions} onChange={(instructions) => set({ instructions })} courseId={courseId} readOnly={readOnly} minHeightClass="min-h-[200px]" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor={`${uid}-submit`}>Students submit</label>
          <select id={`${uid}-submit`} className={inputClass} value={content.submission} disabled={readOnly} onChange={(e) => set({ submission: e.target.value as ActivityContent['ASSIGNMENT']['submission'] })}>
            <option value="TEXT">A written answer</option>
            <option value="FILE">A file</option>
            <option value="TEXT_OR_FILE">A written answer or a file</option>
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor={`${uid}-due`}>Due (days after enrolling, optional)</label>
          <input
            id={`${uid}-due`}
            className={inputClass}
            type="number"
            min={1}
            max={365}
            value={content.dueDaysAfterEnrollment ?? ''}
            disabled={readOnly}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value, 10)
              set({ dueDaysAfterEnrollment: Number.isInteger(n) ? Math.max(1, Math.min(365, n)) : null })
            }}
          />
        </div>
      </div>
    </div>
  )
}

export function FlashcardsEditor({ content, onChange, readOnly }: EditorProps<'FLASHCARDS'>) {
  const cards = content.cards
  const set = (next: typeof cards) => onChange({ ...content, cards: next })
  return (
    <div className="space-y-3">
      {cards.map((c, i) => (
        <div key={c.id} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] items-start rounded-xl border border-slate-200 p-3">
          <textarea className={inputClass} rows={2} maxLength={500} value={c.front} disabled={readOnly} placeholder="Front" aria-label={`Card ${i + 1} front`} onChange={(e) => set(cards.map((x, j) => (j === i ? { ...x, front: e.target.value } : x)))} />
          <textarea className={inputClass} rows={2} maxLength={1000} value={c.back} disabled={readOnly} placeholder="Back" aria-label={`Card ${i + 1} back`} onChange={(e) => set(cards.map((x, j) => (j === i ? { ...x, back: e.target.value } : x)))} />
          <RowActions index={i} count={cards.length} label="card" readOnly={readOnly} onMove={(d) => set(move(cards, i, d))} onRemove={() => set(cards.filter((_, j) => j !== i))} />
        </div>
      ))}
      {!readOnly && cards.length < 200 && <AddButton onClick={() => set([...cards, { id: itemId(), front: '', back: '' }])}>Add card</AddButton>}
    </div>
  )
}

export function VideoEditor({ content, onChange, courseId, readOnly }: EditorProps<'VIDEO'>) {
  const set = (patch: Partial<ActivityContent['VIDEO']>) => onChange({ ...content, ...patch })
  const uid = useId()
  const [progress, setProgress] = useState<number | null>(null)
  // Bumped when captions change so the preview re-reads its caption track.
  const [captionsVersion, setCaptionsVersion] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  async function upload(file: File) {
    setProgress(0)
    try {
      const mediaId = await uploadMedia(file, 'course-video', courseId, setProgress)
      set({ mediaId })
    } catch (err) {
      toast({ title: 'Upload failed', description: (err as Error).message, variant: 'destructive' })
    } finally {
      setProgress(null)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className={labelClass}>Video file</p>
        {content.mediaId ? (
          <CaptionedVideo mediaId={content.mediaId} captionsVersion={captionsVersion} controls preload="metadata" className="w-full rounded-xl bg-black max-h-[420px]" />
        ) : (
          <div className="rounded-xl border-2 border-dashed border-slate-200 p-10 text-center text-sm text-slate-500">
            <Film className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            Upload an MP4, WebM or MOV file. Videos are hosted on MyVow and never embedded from other sites.
          </div>
        )}
        {!readOnly && (
          <div className="mt-3 flex items-center gap-3">
            <button type="button" className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white hover:bg-mv-plum/90 disabled:opacity-50" disabled={progress !== null} onClick={() => input.current?.click()}>
              {content.mediaId ? 'Replace video' : 'Upload video'}
            </button>
            {progress !== null && (
              <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin" /> Uploading {Math.round(progress * 100)}%
              </span>
            )}
            <input aria-label="Upload video file"
              ref={input}
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void upload(f)
              }}
            />
          </div>
        )}
      </div>
      {content.mediaId && (
        <div>
          <p className={labelClass}>Captions</p>
          {readOnly ? (
            <p className="text-sm text-slate-500">Captions can be changed while the course is a draft.</p>
          ) : (
            <CaptionUploader key={content.mediaId} mediaId={content.mediaId} onChange={() => setCaptionsVersion((v) => v + 1)} />
          )}
        </div>
      )}
      <div>
        <label className={labelClass} htmlFor={`${uid}-transcript`}>Transcript (recommended for accessibility)</label>
        <textarea id={`${uid}-transcript`} className={inputClass} rows={5} maxLength={50_000} value={content.transcript} disabled={readOnly} onChange={(e) => set({ transcript: e.target.value })} />
      </div>
      <div>
        <p className={labelClass}>Notes below the video (optional)</p>
        <RichTextEditor value={content.notes} onChange={(notes) => set({ notes })} courseId={courseId} readOnly={readOnly} allowMedia={false} minHeightClass="min-h-[100px]" />
      </div>
      <div className="space-y-3">
        <p className={labelClass}>Checkpoint questions (pause the video at a time)</p>
        {content.checkpoints.map((cp, i) => (
          <div key={cp.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                Pause at
                <input
                  className={`${inputClass} w-24`}
                  type="number"
                  min={0}
                  value={cp.atSeconds}
                  disabled={readOnly}
                  onChange={(e) =>
                    set({ checkpoints: content.checkpoints.map((x, j) => (j === i ? { ...x, atSeconds: Math.max(0, Number.parseInt(e.target.value || '0', 10)) } : x)) })
                  }
                />
                seconds
              </label>
              <RowActions index={i} count={content.checkpoints.length} label="checkpoint" readOnly={readOnly} onMove={(d) => set({ checkpoints: move(content.checkpoints, i, d) })} onRemove={() => set({ checkpoints: content.checkpoints.filter((_, j) => j !== i) })} />
            </div>
            <QuestionEditor question={cp.question} readOnly={readOnly} onChange={(q) => set({ checkpoints: content.checkpoints.map((x, j) => (j === i ? { ...x, question: q } : x)) })} />
          </div>
        ))}
        {!readOnly && content.checkpoints.length < 50 && (
          <AddButton onClick={() => set({ checkpoints: [...content.checkpoints, { id: itemId(), atSeconds: 0, question: newQuestion() }] })}>Add checkpoint question</AddButton>
        )}
      </div>
    </div>
  )
}

/** Pick the editor for an activity type. */
export function ActivityContentEditor({
  type,
  content,
  onChange,
  courseId,
  readOnly,
}: {
  type: ActivityType
  content: unknown
  onChange: (next: unknown) => void
  courseId: string
  readOnly: boolean
}) {
  const props = { content: content as never, onChange: onChange as never, courseId, readOnly }
  switch (type) {
    case 'LESSON':
      return <LessonEditor {...props} />
    case 'VIDEO':
      return <VideoEditor {...props} />
    case 'QUIZ':
      return <QuizEditor {...props} />
    case 'REFLECTION':
      return <ReflectionEditor {...props} />
    case 'JOURNAL':
      return <JournalEditor {...props} />
    case 'WORKSHEET':
      return <WorksheetEditor {...props} />
    case 'ASSIGNMENT':
      return <AssignmentEditor {...props} />
    case 'FLASHCARDS':
      return <FlashcardsEditor {...props} />
  }
}
