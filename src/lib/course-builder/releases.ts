/**
 * Releases: the approved, immutable copy of a course that students study.
 *
 * A snapshot is built from the builder tree at approval time and validated
 * again on every read, so a snapshot can never carry content the builder would
 * have refused. Two views are derived from it:
 *
 *   - the AUTHOR view (preview, admin review) is the snapshot as approved;
 *   - the STUDENT view removes what a learner must not receive: facilitator
 *     notes, and every quiz and checkpoint answer key. Answers are checked on
 *     the server (src/lib/course-builder/learning.ts), so the key never
 *     reaches the browser before the learner has answered.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { z } from 'zod'
import { parseActivityContent, ACTIVITY_TYPES, LESSON_TYPES, type ActivityType, type Question } from './schemas'
import type { RichTextNode } from './rich-text'

export const RELEASE_SNAPSHOT_VERSION = 1

const activitySchema = z.object({
  id: z.string().uuid(),
  type: z.enum(ACTIVITY_TYPES),
  title: z.string().min(1).max(150),
  content: z.unknown(),
})

export const releaseSnapshotSchema = z.object({
  version: z.literal(RELEASE_SNAPSHOT_VERSION),
  course: z.object({
    title: z.string().min(1).max(150),
    subtitle: z.string().max(200).nullable(),
    description: z.string(),
    audience: z.string().max(60).nullable(),
    category: z.string().max(60).nullable(),
    learningOutcomes: z.array(z.string()),
    thumbnailMediaId: z.string().uuid().nullable(),
  }),
  sections: z.array(
    z.object({
      id: z.string().uuid(),
      title: z.string().min(1).max(150),
      description: z.string().nullable(),
      lessons: z.array(
        z.object({
          id: z.string().uuid(),
          title: z.string().min(1).max(150),
          summary: z.string().nullable(),
          lessonType: z.enum(LESSON_TYPES),
          estimatedMinutes: z.number().int().min(0),
          activities: z.array(activitySchema),
        })
      ),
    })
  ),
})

export type ReleaseSnapshot = z.infer<typeof releaseSnapshotSchema>
export type SnapshotActivity = ReleaseSnapshot['sections'][number]['lessons'][number]['activities'][number]

type TreeLike = {
  title: string
  subtitle: string | null
  description: string
  audience: string | null
  category: string | null
  learningOutcomes: string[]
  thumbnailMediaId: string | null
  sections: {
    id: string
    title: string
    description: string | null
    lessons: {
      id: string
      title: string
      summary: string | null
      lessonType: string
      estimatedMinutes: number
      activities: { id: string; type: string; title: string; content: unknown }[]
    }[]
  }[]
}

export class ReleaseError extends Error {}

/** Build a snapshot from the live tables, validating every activity. */
export function snapshotFromTree(tree: TreeLike): ReleaseSnapshot {
  const snapshot = {
    version: RELEASE_SNAPSHOT_VERSION,
    course: {
      title: tree.title,
      subtitle: tree.subtitle,
      description: tree.description,
      audience: tree.audience,
      category: tree.category,
      learningOutcomes: tree.learningOutcomes,
      thumbnailMediaId: tree.thumbnailMediaId,
    },
    sections: tree.sections.map((s) => ({
      id: s.id,
      title: s.title,
      description: s.description,
      lessons: s.lessons.map((l) => ({
        id: l.id,
        title: l.title,
        summary: l.summary,
        lessonType: l.lessonType,
        estimatedMinutes: l.estimatedMinutes,
        activities: l.activities.map((a) => {
          const parsed = parseActivityContent(a.type as ActivityType, a.content)
          if (!parsed.ok) throw new ReleaseError(`"${a.title}" has invalid content: ${parsed.error}`)
          return { id: a.id, type: a.type, title: a.title, content: parsed.content }
        }),
      })),
    })),
  }
  return parseSnapshot(snapshot)
}

/** Parse a stored snapshot; activity bodies are re-validated. */
export function parseSnapshot(raw: unknown): ReleaseSnapshot {
  const parsed = releaseSnapshotSchema.safeParse(raw)
  if (!parsed.success) throw new ReleaseError('This release is unreadable.')
  for (const a of allActivities(parsed.data)) {
    const content = parseActivityContent(a.type, a.content)
    if (!content.ok) throw new ReleaseError(`This release has invalid content in "${a.title}".`)
    a.content = content.content
  }
  return parsed.data
}

export function allActivities(snapshot: ReleaseSnapshot): SnapshotActivity[] {
  return snapshot.sections.flatMap((s) => s.lessons.flatMap((l) => l.activities))
}

export function findActivity(snapshot: ReleaseSnapshot, activityId: string): SnapshotActivity | null {
  return allActivities(snapshot).find((a) => a.id === activityId) ?? null
}

// ---------------------------------------------------------------------------
// Student view
// ---------------------------------------------------------------------------

/** A question as a learner receives it: no correct answer, no explanation. */
export type StudentQuestion = Omit<Question, 'correct' | 'acceptedAnswers' | 'explanation'>

function stripQuestion(q: Question): StudentQuestion {
  return { id: q.id, kind: q.kind, prompt: q.prompt, options: q.options }
}

function stripNotes(node: RichTextNode): RichTextNode | null {
  if (node.type === 'counsellingNote') return null
  if (!node.content) return node
  return { ...node, content: node.content.map(stripNotes).filter((n): n is RichTextNode => n !== null) }
}

function stripDocs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripDocs)
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (obj.type === 'doc' && Array.isArray(obj.content)) {
      const cleaned = stripNotes(obj as unknown as RichTextNode)
      return cleaned && cleaned.content && cleaned.content.length > 0 ? cleaned : { type: 'doc', content: [{ type: 'paragraph' }] }
    }
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, stripDocs(v)]))
  }
  return value
}

/** Remove answer keys and facilitator notes from one activity body. */
export function studentActivityContent(type: ActivityType, content: unknown): unknown {
  const c = stripDocs(content) as Record<string, any>
  if (type === 'QUIZ') return { ...c, questions: (c.questions as Question[]).map(stripQuestion) }
  if (type === 'VIDEO') {
    return { ...c, checkpoints: (c.checkpoints as { id: string; atSeconds: number; question: Question }[]).map((cp) => ({ ...cp, question: stripQuestion(cp.question) })) }
  }
  return c
}

export function studentView(snapshot: ReleaseSnapshot): ReleaseSnapshot {
  return {
    ...snapshot,
    sections: snapshot.sections.map((s) => ({
      ...s,
      lessons: s.lessons.map((l) => ({
        ...l,
        activities: l.activities.map((a) => ({ ...a, content: studentActivityContent(a.type, a.content) })),
      })),
    })),
  }
}

/** Every mediaId a snapshot references (course cover included). */
export function snapshotMediaIds(snapshot: ReleaseSnapshot): Set<string> {
  const ids = new Set<string>()
  if (snapshot.course.thumbnailMediaId) ids.add(snapshot.course.thumbnailMediaId)
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      if (typeof o.mediaId === 'string') ids.add(o.mediaId)
      Object.values(o).forEach(walk)
    }
  }
  walk(snapshot.sections)
  return ids
}
