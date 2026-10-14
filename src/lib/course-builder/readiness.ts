/**
 * Is a course complete enough to submit for review?
 *
 * Structure validation (schemas.ts) lets drafts be incomplete. This is the
 * gate before a course leaves the coach's hands: it lists every concrete gap
 * with where it is, so the builder can show a checklist rather than a single
 * "not ready" message. An empty list means ready.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { parseActivityContent, type ActivityType, type Question } from './schemas'
import { richTextToPlainText, type RichTextDoc } from './rich-text'

export type ReadinessIssue = {
  /** Where the problem is, for the builder to jump to. */
  sectionId?: string
  lessonId?: string
  activityId?: string
  message: string
}

export type ReadinessCourse = {
  title: string
  description: string
  learningOutcomes: string[]
  thumbnailMediaId: string | null
  priceCents: number
  visibility?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
  sections: {
    id: string
    title: string
    lessons: {
      id: string
      title: string
      activities: { id: string; title: string; type: ActivityType; content: unknown; aiDraft: boolean }[]
    }[]
  }[]
}

export const MIN_DESCRIPTION_CHARS = 80

export function readinessIssues(course: ReadinessCourse): ReadinessIssue[] {
  const issues: ReadinessIssue[] = []

  if (course.description.trim().length < MIN_DESCRIPTION_CHARS) {
    issues.push({ message: `Write a course description of at least ${MIN_DESCRIPTION_CHARS} characters.` })
  }
  if (course.learningOutcomes.length === 0) {
    issues.push({ message: 'Add at least one learning outcome.' })
  }
  if (!course.thumbnailMediaId) {
    issues.push({ message: 'Upload a course thumbnail.' })
  }
  if (course.sections.length === 0) {
    issues.push({ message: 'Add at least one section.' })
  }
  if (course.visibility === 'PRIVATE') {
    issues.push({ message: 'Choose who can find this course (listed or unlisted). A private course cannot be enrolled in.' })
  }

  for (const section of course.sections) {
    if (section.lessons.length === 0) {
      issues.push({ sectionId: section.id, message: `Section "${section.title}" has no lessons.` })
    }
    for (const lesson of section.lessons) {
      if (lesson.activities.length === 0) {
        issues.push({
          sectionId: section.id,
          lessonId: lesson.id,
          message: `Lesson "${lesson.title}" has no activities.`,
        })
      }
      for (const activity of lesson.activities) {
        const at = { sectionId: section.id, lessonId: lesson.id, activityId: activity.id }
        if (activity.aiDraft) {
          issues.push({ ...at, message: `"${activity.title}" is an AI draft nobody has reviewed yet. Open it, check it, and save.` })
        }
        const parsed = parseActivityContent(activity.type, activity.content)
        if (!parsed.ok) {
          issues.push({ ...at, message: `"${activity.title}" has invalid content: ${parsed.error}` })
          continue
        }
        for (const message of activityGaps(activity.type, parsed.content)) {
          issues.push({ ...at, message: `"${activity.title}": ${message}` })
        }
      }
    }
  }
  return issues
}

function isBlankDoc(doc: RichTextDoc | undefined): boolean {
  return !doc || richTextToPlainText(doc, 'student').trim().length === 0
}

/** What is missing inside one activity body. */
export function activityGaps(type: ActivityType, content: unknown): string[] {
  const c = content as Record<string, any>
  switch (type) {
    case 'LESSON':
      return isBlankDoc(c.body) ? ['the lesson has no content yet.'] : []
    case 'VIDEO': {
      const gaps: string[] = []
      if (!c.mediaId) gaps.push('upload the video file.')
      ;(c.checkpoints as { question: Question }[]).forEach((cp, i) =>
        questionGaps(cp.question).forEach((g) => gaps.push(`checkpoint ${i + 1}: ${g}`))
      )
      return gaps
    }
    case 'QUIZ': {
      const questions = c.questions as Question[]
      if (questions.length === 0) return ['add at least one question.']
      return questions.flatMap((q, i) => questionGaps(q).map((g) => `question ${i + 1}: ${g}`))
    }
    case 'REFLECTION':
      return (c.prompts as { text: string }[]).some((p) => p.text.trim()) ||
        (c.selfAssessment as { statement: string }[]).some((s) => s.statement.trim())
        ? []
        : ['add at least one reflection prompt or self-assessment statement.']
    case 'JOURNAL':
      return (c.prompts as { text: string }[]).some((p) => p.text.trim()) ? [] : ['add at least one journal prompt.']
    case 'WORKSHEET': {
      const fields = c.fields as { label: string; kind: string; options: string[] }[]
      if (fields.length === 0) return ['add at least one worksheet field.']
      const gaps: string[] = []
      fields.forEach((f, i) => {
        if (!f.label.trim()) gaps.push(`field ${i + 1} needs a label.`)
        if (f.kind === 'CHECKLIST' && f.options.filter((o) => o.trim()).length === 0) {
          gaps.push(`field ${i + 1} is a checklist with no items.`)
        }
      })
      return gaps
    }
    case 'ASSIGNMENT':
      return isBlankDoc(c.instructions) ? ['write the assignment instructions.'] : []
    case 'FLASHCARDS': {
      const cards = c.cards as { front: string; back: string }[]
      if (cards.length === 0) return ['add at least one card.']
      return cards.some((card) => !card.front.trim() || !card.back.trim())
        ? ['every card needs both a front and a back.']
        : []
    }
  }
}

/** What is missing inside one question. */
export function questionGaps(q: Question): string[] {
  const gaps: string[] = []
  if (!q.prompt.trim()) gaps.push('the question has no wording.')
  switch (q.kind) {
    case 'MULTIPLE_CHOICE':
    case 'MULTI_SELECT': {
      const filled = q.options.filter((o) => o.trim())
      if (filled.length < 2) gaps.push('add at least two answer choices.')
      if (q.options.some((o) => !o.trim())) gaps.push('remove or fill in the empty answer choice.')
      if (q.correct.length === 0) gaps.push('mark the correct answer.')
      break
    }
    case 'TRUE_FALSE':
      if (q.correct.length !== 1) gaps.push('mark whether the statement is true or false.')
      break
    case 'FILL_BLANK':
      if (q.acceptedAnswers.filter((a) => a.trim()).length === 0) gaps.push('add at least one accepted answer.')
      break
  }
  return gaps
}
