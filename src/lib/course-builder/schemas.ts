/**
 * Validation for everything the course builder accepts.
 *
 * Two levels, deliberately separate:
 *   - STRUCTURE (the zod schemas here) runs on every write. It guarantees
 *     types, bounds and the rich-text allow-list, but lets a draft be
 *     incomplete -- a coach must be able to save a quiz with no questions yet.
 *   - READINESS (src/lib/course-builder/readiness.ts) runs before submission
 *     for review and lists what is still missing: a quiz with no questions, a
 *     video with no file, a multiple-choice question with no correct answer.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { z } from 'zod'
import { sanitizeRichText, type RichTextDoc } from './rich-text'

export const ACTIVITY_TYPES = [
  'LESSON',
  'VIDEO',
  'QUIZ',
  'REFLECTION',
  'WORKSHEET',
  'JOURNAL',
  'ASSIGNMENT',
  'FLASHCARDS',
] as const
export type ActivityType = (typeof ACTIVITY_TYPES)[number]

export const LESSON_TYPES = ['STANDARD', 'VIDEO', 'INTERACTIVE', 'ASSESSMENT'] as const
export type LessonType = (typeof LESSON_TYPES)[number]

export const VISIBILITIES = ['PRIVATE', 'UNLISTED', 'PUBLIC'] as const

/** What the builder shows for each activity type. */
export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  LESSON: 'Lesson content',
  VIDEO: 'Video',
  QUIZ: 'Quiz',
  REFLECTION: 'Reflection',
  WORKSHEET: 'Worksheet',
  JOURNAL: 'Journal',
  ASSIGNMENT: 'Assignment',
  FLASHCARDS: 'Flashcards',
}

/** Rich text, sanitised as it is parsed. */
export const richTextSchema = z.unknown().transform((value, ctx): RichTextDoc => {
  try {
    return sanitizeRichText(value)
  } catch (err) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message })
    return z.NEVER
  }
})

const itemId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Invalid item id')
const mediaId = z.string().uuid()
const text = (max: number) => z.string().trim().max(max)

// ---------------------------------------------------------------------------
// Activity content, one schema per type
// ---------------------------------------------------------------------------

export const QUESTION_KINDS = ['MULTIPLE_CHOICE', 'MULTI_SELECT', 'TRUE_FALSE', 'FILL_BLANK'] as const
export type QuestionKind = (typeof QUESTION_KINDS)[number]

export const questionSchema = z
  .object({
    id: itemId,
    kind: z.enum(QUESTION_KINDS),
    prompt: text(1000),
    /** Choices for MULTIPLE_CHOICE / MULTI_SELECT. TRUE_FALSE uses True/False implicitly. */
    options: z.array(text(300)).max(8).default([]),
    /** Indexes into `options` (or 0 = True, 1 = False). */
    correct: z.array(z.number().int().min(0).max(7)).max(8).default([]),
    /** Accepted answers for FILL_BLANK, compared case- and space-insensitively. */
    acceptedAnswers: z.array(text(200)).max(10).default([]),
    explanation: text(2000).default(''),
  })
  .superRefine((q, ctx) => {
    const optionCount = q.kind === 'TRUE_FALSE' ? 2 : q.options.length
    if (q.correct.some((i) => i >= optionCount) && q.kind !== 'FILL_BLANK') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'A correct answer points at a choice that does not exist' })
    }
    if ((q.kind === 'MULTIPLE_CHOICE' || q.kind === 'TRUE_FALSE') && q.correct.length > 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Only one answer can be correct for this question type' })
    }
  })
export type Question = z.infer<typeof questionSchema>

export const lessonContentSchema = z.object({
  body: richTextSchema,
})

export const videoContentSchema = z.object({
  /** Null while the coach has not uploaded yet; readiness requires it. */
  mediaId: mediaId.nullable().default(null),
  transcript: text(50_000).default(''),
  notes: richTextSchema.optional(),
  /** Questions that pause the video at a timestamp (H5P Interactive Video). */
  checkpoints: z
    .array(
      z.object({
        id: itemId,
        atSeconds: z.number().int().min(0).max(24 * 60 * 60),
        question: questionSchema,
      })
    )
    .max(50)
    .default([]),
})

export const quizContentSchema = z.object({
  instructions: text(2000).default(''),
  passMarkPct: z.number().int().min(0).max(100).default(70),
  shuffleQuestions: z.boolean().default(false),
  questions: z.array(questionSchema).max(100).default([]),
})

const promptList = z.array(z.object({ id: itemId, text: text(1000) })).max(20).default([])

export const reflectionContentSchema = z.object({
  intro: richTextSchema.optional(),
  prompts: promptList,
  selfAssessment: z.array(z.object({ id: itemId, statement: text(300) })).max(20).default([]),
  scaleMinLabel: text(40).default('Not at all'),
  scaleMaxLabel: text(40).default('Completely'),
})

export const journalContentSchema = z.object({
  intro: richTextSchema.optional(),
  prompts: promptList,
})

export const WORKSHEET_FIELD_KINDS = ['SHORT_TEXT', 'LONG_TEXT', 'CHECKLIST', 'SCALE'] as const

export const worksheetContentSchema = z.object({
  instructions: richTextSchema.optional(),
  fields: z
    .array(
      z.object({
        id: itemId,
        label: text(300),
        kind: z.enum(WORKSHEET_FIELD_KINDS),
        options: z.array(text(200)).max(20).default([]),
        required: z.boolean().default(false),
      })
    )
    .max(50)
    .default([]),
})

export const ASSIGNMENT_SUBMISSIONS = ['TEXT', 'FILE', 'TEXT_OR_FILE'] as const

export const assignmentContentSchema = z.object({
  instructions: richTextSchema.optional(),
  submission: z.enum(ASSIGNMENT_SUBMISSIONS).default('TEXT'),
  dueDaysAfterEnrollment: z.number().int().min(1).max(365).nullable().default(null),
})

export const flashcardsContentSchema = z.object({
  cards: z.array(z.object({ id: itemId, front: text(500), back: text(1000) })).max(200).default([]),
})

export const ACTIVITY_CONTENT_SCHEMA = {
  LESSON: lessonContentSchema,
  VIDEO: videoContentSchema,
  QUIZ: quizContentSchema,
  REFLECTION: reflectionContentSchema,
  WORKSHEET: worksheetContentSchema,
  JOURNAL: journalContentSchema,
  ASSIGNMENT: assignmentContentSchema,
  FLASHCARDS: flashcardsContentSchema,
} as const

export type ActivityContent = {
  LESSON: z.infer<typeof lessonContentSchema>
  VIDEO: z.infer<typeof videoContentSchema>
  QUIZ: z.infer<typeof quizContentSchema>
  REFLECTION: z.infer<typeof reflectionContentSchema>
  WORKSHEET: z.infer<typeof worksheetContentSchema>
  JOURNAL: z.infer<typeof journalContentSchema>
  ASSIGNMENT: z.infer<typeof assignmentContentSchema>
  FLASHCARDS: z.infer<typeof flashcardsContentSchema>
}

export type ParsedActivityContent =
  | { ok: true; content: ActivityContent[ActivityType] }
  | { ok: false; error: string }

/** Validate an activity body for its type. The single entry point every write uses. */
export function parseActivityContent(type: ActivityType, raw: unknown): ParsedActivityContent {
  const schema = ACTIVITY_CONTENT_SCHEMA[type] as z.ZodTypeAny
  const result = schema.safeParse(raw ?? {})
  // The schema is chosen by `type`, so what it parses to IS ActivityContent for
  // that type -- but the ZodTypeAny above erases it, and zod 4 parses that to
  // `unknown` where zod 3 parsed it to `any`. Restating the type is what the
  // `any` used to do silently; the lookup table is what makes it true.
  if (result.success) return { ok: true, content: result.data as ActivityContent[ActivityType] }
  const issue = result.error.issues[0]
  const where = issue?.path?.length ? ` (${issue.path.join('.')})` : ''
  return { ok: false, error: `${issue?.message ?? 'Invalid content'}${where}` }
}

/** The starting body for a new activity of each type. */
export function defaultActivityContent(type: ActivityType): ActivityContent[ActivityType] {
  const parsed = parseActivityContent(type, type === 'LESSON' ? { body: { type: 'doc', content: [{ type: 'paragraph' }] } } : {})
  if (!parsed.ok) throw new Error(`Default content for ${type} does not validate: ${parsed.error}`)
  return parsed.content
}

// ---------------------------------------------------------------------------
// Course, section, lesson, activity inputs
// ---------------------------------------------------------------------------

/**
 * Upper bound on a course price, as a sanity check against a typo (an extra
 * zero), not a business rule. Overridable without a deploy.
 */
export function maxCoursePriceCents(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number.parseInt(env.COURSE_MAX_PRICE_CENTS ?? '', 10)
  return Number.isInteger(raw) && raw > 0 ? raw : 500_000
}

/**
 * Currencies a coach may price a course in. Payouts run through Stripe
 * Connect, so this is the set the platform has enabled for payouts -- a
 * deployment setting, not a code change. Defaults to USD.
 */
export function allowedCourseCurrencies(env: NodeJS.ProcessEnv = process.env): string[] {
  const list = (env.NEXT_PUBLIC_COURSE_CURRENCIES ?? 'USD')
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^[A-Z]{3}$/.test(c))
  return list.length > 0 ? list : ['USD']
}

export const courseCreateSchema = z.object({
  title: text(150).min(3, 'Give the course a title of at least 3 characters'),
  subtitle: text(200).optional(),
  description: text(20_000).optional(),
  category: text(60).optional(),
  audience: text(60).optional(),
})

export const courseUpdateSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    title: text(150).min(3).optional(),
    subtitle: text(200).nullable().optional(),
    description: text(20_000).optional(),
    category: text(60).nullable().optional(),
    audience: text(60).nullable().optional(),
    learningOutcomes: z.array(text(300).min(1)).max(20).optional(),
    priceCents: z.number().int().min(0).optional(),
    currency: z.string().regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code').optional(),
    visibility: z.enum(VISIBILITIES).optional(),
    thumbnailMediaId: mediaId.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.priceCents !== undefined && v.priceCents > maxCoursePriceCents()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Price is above the allowed maximum', path: ['priceCents'] })
    }
    if (v.currency !== undefined && !allowedCourseCurrencies().includes(v.currency)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'That currency is not enabled for course sales', path: ['currency'] })
    }
  })

export const sectionCreateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  title: text(150).min(1),
  description: text(2000).optional(),
})

export const sectionUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  title: text(150).min(1).optional(),
  description: text(2000).nullable().optional(),
})

export const lessonCreateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  sectionId: z.string().uuid(),
  title: text(150).min(1),
  lessonType: z.enum(LESSON_TYPES).default('STANDARD'),
})

export const lessonUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  title: text(150).min(1).optional(),
  summary: text(2000).nullable().optional(),
  lessonType: z.enum(LESSON_TYPES).optional(),
  estimatedMinutes: z.number().int().min(0).max(24 * 60).optional(),
})

export const activityCreateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  lessonId: z.string().uuid(),
  type: z.enum(ACTIVITY_TYPES),
  title: text(150).min(1).optional(),
})

export const activityUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  title: text(150).min(1).optional(),
  content: z.unknown().optional(),
})

/** Reorder children of one parent, or move one item to another parent. */
export const reorderSchema = z.discriminatedUnion('level', [
  z.object({
    level: z.literal('section'),
    expectedVersion: z.number().int().min(1),
    orderedIds: z.array(z.string().uuid()).max(500),
  }),
  z.object({
    level: z.literal('lesson'),
    expectedVersion: z.number().int().min(1),
    sectionId: z.string().uuid(),
    orderedIds: z.array(z.string().uuid()).max(500),
  }),
  z.object({
    level: z.literal('activity'),
    expectedVersion: z.number().int().min(1),
    lessonId: z.string().uuid(),
    orderedIds: z.array(z.string().uuid()).max(500),
  }),
])
export type ReorderInput = z.infer<typeof reorderSchema>

export const moveSchema = z.discriminatedUnion('level', [
  z.object({
    level: z.literal('lesson'),
    expectedVersion: z.number().int().min(1),
    id: z.string().uuid(),
    toSectionId: z.string().uuid(),
    toIndex: z.number().int().min(0),
  }),
  z.object({
    level: z.literal('activity'),
    expectedVersion: z.number().int().min(1),
    id: z.string().uuid(),
    toLessonId: z.string().uuid(),
    toIndex: z.number().int().min(0),
  }),
])
export type MoveInput = z.infer<typeof moveSchema>

// ---------------------------------------------------------------------------
// Course JSON: the portable, versioned representation (Phase 7 of the brief)
// ---------------------------------------------------------------------------

export const COURSE_JSON_SCHEMA_VERSION = 1

export const MAX_SECTIONS = 50
export const MAX_LESSONS_PER_SECTION = 50
export const MAX_ACTIVITIES_PER_LESSON = 30

const courseJsonActivity = z.object({
  type: z.enum(ACTIVITY_TYPES),
  title: text(150).min(1),
  content: z.unknown(),
})

const courseJsonLesson = z.object({
  title: text(150).min(1),
  summary: text(2000).nullable().optional(),
  lessonType: z.enum(LESSON_TYPES).default('STANDARD'),
  estimatedMinutes: z.number().int().min(0).max(24 * 60).default(0),
  activities: z.array(courseJsonActivity).max(MAX_ACTIVITIES_PER_LESSON).default([]),
})

const courseJsonSection = z.object({
  title: text(150).min(1),
  description: text(2000).nullable().optional(),
  lessons: z.array(courseJsonLesson).max(MAX_LESSONS_PER_SECTION).default([]),
})

export const courseJsonSchema = z.object({
  schemaVersion: z.literal(COURSE_JSON_SCHEMA_VERSION),
  course: z.object({
    title: text(150).min(3),
    subtitle: text(200).nullable().optional(),
    description: text(20_000).default(''),
    category: text(60).nullable().optional(),
    audience: text(60).nullable().optional(),
    learningOutcomes: z.array(text(300).min(1)).max(20).default([]),
    sections: z.array(courseJsonSection).max(MAX_SECTIONS).default([]),
  }),
})
export type CourseJson = z.infer<typeof courseJsonSchema>
