/**
 * What the course AI agents must return, and how their output becomes course
 * content.
 *
 * Model output is untrusted input. Every agent's JSON is parsed with a schema
 * here, then converted into the SAME structures a coach would produce by hand
 * and validated by the same rules (schemas.ts / rich-text.ts). A model can
 * therefore never write something the builder would not accept from a person:
 * no raw HTML, no unknown node types, no media, no out-of-range answers.
 *
 * The converters are pure so they are exhaustively tested without a model.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { z } from 'zod'
import { itemId } from './ids'
import { sanitizeRichText, type RichTextDoc, type RichTextNode } from './rich-text'
import {
  parseActivityContent,
  questionSchema,
  type ActivityContent,
  type ActivityType,
  type Question,
} from './schemas'

const str = (max: number) => z.string().trim().min(1).max(max)
const optStr = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : undefined))

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

export const OUTLINE_LIMITS = {
  minSections: 1,
  maxSections: 12,
  minLessons: 1,
  maxLessonsPerSection: 8,
} as const

export const outlineOutputSchema = z.object({
  title: str(150),
  subtitle: optStr(200),
  description: str(4000),
  learningOutcomes: z.array(str(300)).min(1).max(8),
  sections: z
    .array(
      z.object({
        title: str(150),
        description: optStr(1000),
        lessons: z
          .array(
            z.object({
              title: str(150),
              summary: str(1000),
              estimatedMinutes: z.coerce.number().int().min(5).max(180).catch(20),
              objectives: z.array(str(300)).max(5).catch([]),
            })
          )
          .min(OUTLINE_LIMITS.minLessons)
          .max(OUTLINE_LIMITS.maxLessonsPerSection),
      })
    )
    .min(OUTLINE_LIMITS.minSections)
    .max(OUTLINE_LIMITS.maxSections),
})
export type CourseOutline = z.infer<typeof outlineOutputSchema>

// ---------------------------------------------------------------------------
// Lesson writer: typed blocks, converted to TipTap JSON by us
// ---------------------------------------------------------------------------

export const LESSON_BLOCK_KINDS = [
  'heading',
  'paragraph',
  'bullets',
  'numbered',
  'learningObjective',
  'reflection',
  'journalPrompt',
  'homework',
  'callout',
  'scripture',
] as const

const lessonBlock = z.object({
  kind: z.enum(LESSON_BLOCK_KINDS),
  text: z.string().trim().max(4000).optional().nullable(),
  items: z.array(z.string().trim().min(1).max(1000)).max(20).optional().nullable(),
})

export const lessonOutputSchema = z.object({
  blocks: z.array(lessonBlock).min(1).max(80),
})
export type LessonBlocks = z.infer<typeof lessonOutputSchema>

const textNode = (text: string): RichTextNode => ({ type: 'text', text })
const para = (text: string): RichTextNode => ({ type: 'paragraph', content: [textNode(text)] })

/** Model blocks -> sanitised TipTap document. Blocks with no usable text are skipped. */
export function blocksToDoc(blocks: LessonBlocks['blocks']): RichTextDoc {
  const content: RichTextNode[] = []
  for (const b of blocks) {
    const text = b.text?.trim() ?? ''
    const items = (b.items ?? []).map((i) => i.trim()).filter(Boolean)
    const body = (): RichTextNode[] =>
      items.length > 0
        ? [...(text ? [para(text)] : []), { type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [para(i)] })) }]
        : text
          ? [para(text)]
          : []
    switch (b.kind) {
      case 'heading':
        if (text) content.push({ type: 'heading', attrs: { level: 2 }, content: [textNode(text)] })
        break
      case 'paragraph':
        if (text) content.push(para(text))
        break
      case 'bullets':
      case 'numbered':
        if (items.length > 0) {
          if (text) content.push(para(text))
          content.push({
            type: b.kind === 'bullets' ? 'bulletList' : 'orderedList',
            content: items.map((i) => ({ type: 'listItem', content: [para(i)] })),
          })
        }
        break
      case 'learningObjective':
      case 'reflection':
      case 'journalPrompt':
      case 'homework':
      case 'callout':
      case 'scripture': {
        const inner = body()
        if (inner.length === 0) break
        const type =
          b.kind === 'reflection'
            ? 'reflectionBlock'
            : b.kind === 'scripture'
              ? 'callout'
              : b.kind
        content.push({
          type,
          ...(b.kind === 'scripture' ? { attrs: { tone: 'scripture' } } : b.kind === 'callout' ? { attrs: { tone: 'info' } } : {}),
          content: inner,
        })
        break
      }
    }
  }
  if (content.length === 0) throw new Error('The lesson draft was empty.')
  return sanitizeRichText({ type: 'doc', content })
}

// ---------------------------------------------------------------------------
// Activity agents
// ---------------------------------------------------------------------------

const aiQuestion = z.object({
  kind: z.enum(['MULTIPLE_CHOICE', 'MULTI_SELECT', 'TRUE_FALSE', 'FILL_BLANK']),
  prompt: str(1000),
  options: z.array(z.string().trim().max(300)).max(8).optional().nullable(),
  correct: z.array(z.coerce.number().int().min(0).max(7)).max(8).optional().nullable(),
  acceptedAnswers: z.array(z.string().trim().max(200)).max(10).optional().nullable(),
  explanation: z.string().trim().max(2000).optional().nullable(),
})

export const quizOutputSchema = z.object({ questions: z.array(aiQuestion).min(1).max(30) })

/**
 * Keep only questions that are complete and self-consistent. A model that
 * marks index 5 correct on a 4-option question produces a question nobody can
 * pass; it is dropped rather than repaired by guessing.
 */
export function toQuestions(raw: z.infer<typeof quizOutputSchema>['questions']): Question[] {
  const out: Question[] = []
  for (const q of raw) {
    const candidate = {
      id: itemId(),
      kind: q.kind,
      prompt: q.prompt,
      options: q.kind === 'TRUE_FALSE' || q.kind === 'FILL_BLANK' ? [] : (q.options ?? []).filter((o) => o.trim()),
      correct: q.kind === 'FILL_BLANK' ? [] : [...new Set(q.correct ?? [])].sort((a, b) => a - b),
      acceptedAnswers: q.kind === 'FILL_BLANK' ? (q.acceptedAnswers ?? []).filter((a) => a.trim()) : [],
      explanation: q.explanation ?? '',
    }
    const parsed = questionSchema.safeParse(candidate)
    if (!parsed.success) continue
    const v = parsed.data
    const complete =
      v.kind === 'FILL_BLANK'
        ? v.acceptedAnswers.length > 0
        : v.kind === 'TRUE_FALSE'
          ? v.correct.length === 1
          : v.options.length >= 2 && v.correct.length >= 1
    if (complete) out.push(v)
  }
  return out
}

export const reflectionOutputSchema = z.object({
  intro: optStr(2000),
  prompts: z.array(str(1000)).min(1).max(10),
  selfAssessment: z.array(str(300)).max(10).optional().nullable(),
})

export const journalOutputSchema = z.object({
  intro: optStr(2000),
  prompts: z.array(str(1000)).min(1).max(10),
})

export const worksheetOutputSchema = z.object({
  instructions: str(3000),
  fields: z
    .array(
      z.object({
        label: str(300),
        kind: z.enum(['SHORT_TEXT', 'LONG_TEXT', 'CHECKLIST', 'SCALE']),
        options: z.array(str(200)).max(20).optional().nullable(),
      })
    )
    .min(1)
    .max(20),
})

export const assignmentOutputSchema = z.object({
  instructions: z.array(lessonBlock).min(1).max(30),
  dueDaysAfterEnrollment: z.coerce.number().int().min(1).max(365).optional().nullable().catch(null),
})

export const flashcardsOutputSchema = z.object({
  cards: z.array(z.object({ front: str(500), back: str(1000) })).min(1).max(40),
})

/** The activity types an agent can draft. VIDEO needs a real recording, so it is never generated. */
export const GENERATABLE_TYPES = ['QUIZ', 'REFLECTION', 'JOURNAL', 'WORKSHEET', 'ASSIGNMENT', 'FLASHCARDS'] as const
export type GeneratableType = (typeof GENERATABLE_TYPES)[number]

/** Convert validated agent output for a type into activity content, validated like any write. */
export function toActivityContent(type: GeneratableType | 'LESSON', output: unknown): ActivityContent[ActivityType] {
  let content: unknown
  switch (type) {
    case 'LESSON':
      content = { body: blocksToDoc(lessonOutputSchema.parse(output).blocks) }
      break
    case 'QUIZ': {
      const questions = toQuestions(quizOutputSchema.parse(output).questions)
      if (questions.length === 0) throw new Error('None of the drafted questions were complete.')
      content = { instructions: 'Check your understanding of this lesson.', passMarkPct: 70, shuffleQuestions: false, questions }
      break
    }
    case 'REFLECTION': {
      const r = reflectionOutputSchema.parse(output)
      content = {
        intro: r.intro ? blocksToDoc([{ kind: 'paragraph', text: r.intro }]) : undefined,
        prompts: r.prompts.map((text) => ({ id: itemId(), text })),
        selfAssessment: (r.selfAssessment ?? []).map((statement) => ({ id: itemId(), statement })),
      }
      break
    }
    case 'JOURNAL': {
      const j = journalOutputSchema.parse(output)
      content = {
        intro: j.intro ? blocksToDoc([{ kind: 'paragraph', text: j.intro }]) : undefined,
        prompts: j.prompts.map((text) => ({ id: itemId(), text })),
      }
      break
    }
    case 'WORKSHEET': {
      const w = worksheetOutputSchema.parse(output)
      content = {
        instructions: blocksToDoc([{ kind: 'paragraph', text: w.instructions }]),
        fields: w.fields
          .map((f) => ({
            id: itemId(),
            label: f.label,
            kind: f.kind,
            options: f.kind === 'CHECKLIST' ? (f.options ?? []).filter(Boolean) : [],
            required: false,
          }))
          // A checklist with nothing to tick is useless; make it a long answer instead.
          .map((f) => (f.kind === 'CHECKLIST' && f.options.length === 0 ? { ...f, kind: 'LONG_TEXT' as const } : f)),
      }
      break
    }
    case 'ASSIGNMENT': {
      const a = assignmentOutputSchema.parse(output)
      content = { instructions: blocksToDoc(a.instructions), submission: 'TEXT', dueDaysAfterEnrollment: a.dueDaysAfterEnrollment ?? null }
      break
    }
    case 'FLASHCARDS': {
      const f = flashcardsOutputSchema.parse(output)
      content = { cards: f.cards.map((c) => ({ id: itemId(), front: c.front, back: c.back })) }
      break
    }
  }
  const parsed = parseActivityContent(type, content)
  if (!parsed.ok) throw new Error(`The draft did not validate: ${parsed.error}`)
  return parsed.content
}

// ---------------------------------------------------------------------------
// Rewrite and review
// ---------------------------------------------------------------------------

export const REWRITE_STYLES = ['PROFESSIONAL', 'SIMPLE', 'TEEN', 'PARENT', 'CLINICIAN'] as const
export type RewriteStyle = (typeof REWRITE_STYLES)[number]

export const REWRITE_STYLE_LABEL: Record<RewriteStyle, string> = {
  PROFESSIONAL: 'Professional',
  SIMPLE: 'Simple English',
  TEEN: 'Teen version',
  PARENT: 'Parent version',
  CLINICIAN: 'Clinician version',
}

export const rewriteOutputSchema = z.object({ text: str(20_000) })

export const REVIEW_CATEGORIES = ['GRAMMAR', 'TONE', 'MEDICAL_SAFETY', 'ACCURACY', 'CONSISTENCY'] as const
export type ReviewCategory = (typeof REVIEW_CATEGORIES)[number] | 'SCRIPTURE' | 'READING_LEVEL'
export const REVIEW_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const
export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number]

export const reviewOutputSchema = z.object({
  issues: z
    .array(
      z.object({
        category: z.enum(REVIEW_CATEGORIES),
        severity: z.enum(REVIEW_SEVERITIES),
        excerpt: z.string().trim().max(400).optional().nullable(),
        problem: str(600),
        suggestion: z.string().trim().max(800).optional().nullable(),
      })
    )
    .max(30),
})

export type ReviewIssue = {
  category: ReviewCategory
  severity: ReviewSeverity
  problem: string
  excerpt?: string
  suggestion?: string
  activityId?: string
  lessonId?: string
}
