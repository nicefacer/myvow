/**
 * @jest-environment node
 */
const create = jest.fn()
jest.mock('@/lib/ai/together', () => ({
  togetherClient: () => ({ chat: { completions: { create } } }),
  hasTogetherKey: jest.fn(() => true),
}))
jest.mock('@/lib/prisma', () => ({ prisma: {} }))
jest.mock('@/lib/scripture/corpus', () => ({ lookupVerses: jest.fn() }))

import { hasTogetherKey } from '@/lib/ai/together'
import {
  COURSE_AGENT_CHARTER,
  CourseAiOutputError,
  CourseAiUnavailableError,
  draftActivity,
  planCourseOutline,
  rewriteCourseText,
  reviewCourseText,
  writeLessonDraft,
} from '@/lib/ai/agents'
import { lookupVerses } from '@/lib/scripture/corpus'
import { scriptureIssues } from '@/lib/course-builder/scripture-check'

const reply = (obj: unknown) => ({ choices: [{ message: { content: typeof obj === 'string' ? obj : JSON.stringify(obj) } }] })

beforeEach(() => {
  create.mockReset()
  ;(hasTogetherKey as jest.Mock).mockReturnValue(true)
})

describe('course agents', () => {
  it('refuse to invent content when no model is configured', async () => {
    ;(hasTogetherKey as jest.Mock).mockReturnValue(false)
    await expect(rewriteCourseText({ text: 'Hello there', style: 'SIMPLE' })).rejects.toBeInstanceOf(CourseAiUnavailableError)
    expect(create).not.toHaveBeenCalled()
  })

  it('send the safety charter, JSON mode and a timeout with every call', async () => {
    create.mockResolvedValue(reply({ text: 'Rewritten.' }))
    await expect(rewriteCourseText({ text: 'Original text here', style: 'TEEN' })).resolves.toBe('Rewritten.')
    const [body, options] = create.mock.calls[0]
    expect(body.messages[0].content.startsWith(COURSE_AGENT_CHARTER)).toBe(true)
    expect(body.messages[0].content).toMatch(/teenagers/)
    expect(body.response_format).toEqual({ type: 'json_object' })
    expect(options.timeout).toBeGreaterThan(0)
  })

  it('retry once with the validation error, then succeed', async () => {
    create.mockResolvedValueOnce(reply('not json')).mockResolvedValueOnce(reply({ issues: [] }))
    await expect(reviewCourseText({ title: 'T', text: 'Body' })).resolves.toEqual([])
    expect(create).toHaveBeenCalledTimes(2)
    const second = create.mock.calls[1][0].messages
    expect(second.at(-1).content).toMatch(/not valid JSON/)
  })

  it('give up after two unusable replies', async () => {
    create.mockResolvedValue(reply({ wrong: true }))
    await expect(planCourseOutline({ prompt: 'A course on trust', sectionCount: 2, lessonsPerSection: 2 })).rejects.toBeInstanceOf(CourseAiOutputError)
    expect(create).toHaveBeenCalledTimes(2)
    expect(create.mock.calls[1][0].messages.at(-1).content).toMatch(/did not match the required shape/)
  })

  it('ask the planner for the exact shape requested', async () => {
    create.mockResolvedValue(
      reply({
        title: 'Rebuilding Trust',
        description: 'A course.',
        learningOutcomes: ['Name triggers'],
        sections: [{ title: 'S', lessons: [{ title: 'L', summary: 'x', estimatedMinutes: 20, objectives: [] }] }],
      })
    )
    const outline = await planCourseOutline({ prompt: 'Trust after betrayal', audience: 'Couples', sectionCount: 3, lessonsPerSection: 4 })
    expect(outline.title).toBe('Rebuilding Trust')
    expect(create.mock.calls[0][0].messages[1].content).toMatch(/exactly 3 sections with 4 lessons each/)
  })

  it('return lesson blocks from the writer', async () => {
    create.mockResolvedValue(reply({ blocks: [{ kind: 'paragraph', text: 'Hi' }] }))
    await expect(writeLessonDraft({ courseTitle: 'C', sectionTitle: 'S', lessonTitle: 'L', targetWords: 800 })).resolves.toEqual({ blocks: [{ kind: 'paragraph', text: 'Hi' }] })
  })

  it('convert activity drafts into validated content, and reject unusable ones', async () => {
    create.mockResolvedValue(reply({ cards: [{ front: 'Grace', back: 'Unearned favour' }] }))
    const content: any = await draftActivity({ type: 'FLASHCARDS', courseTitle: 'C', lessonTitle: 'L', lessonText: 'text' })
    expect(content.cards[0]).toMatchObject({ front: 'Grace', back: 'Unearned favour' })
    create.mockResolvedValue(reply({ questions: [{ kind: 'MULTIPLE_CHOICE', prompt: 'x', options: ['a'], correct: [0] }] }))
    await expect(draftActivity({ type: 'QUIZ', courseTitle: 'C', lessonTitle: 'L', lessonText: 'text' })).rejects.toBeInstanceOf(CourseAiOutputError)
  })
})

describe('scriptureIssues', () => {
  it('passes text with no scripture without touching the corpus', async () => {
    await expect(scriptureIssues('Trust grows through kept promises.')).resolves.toEqual([])
    expect(lookupVerses).not.toHaveBeenCalled()
  })

  it('flags a reference that does not exist', async () => {
    ;(lookupVerses as jest.Mock).mockResolvedValue(new Map([['Ephesians 4:32', 'Be kind to one another...']]))
    const issues = await scriptureIssues('Read Ephesians 4:32 and Ephesians 4:99 this week.')
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ category: 'SCRIPTURE', severity: 'HIGH' })
    expect(issues[0].problem).toMatch(/Ephesians 4:99 does not exist/)
  })

  it('fails closed when the corpus cannot be read', async () => {
    ;(lookupVerses as jest.Mock).mockRejectedValue(new Error('db down'))
    const issues = await scriptureIssues('See John 3:16.')
    expect(issues).toEqual([expect.objectContaining({ category: 'SCRIPTURE', severity: 'HIGH' })])
  })
})
