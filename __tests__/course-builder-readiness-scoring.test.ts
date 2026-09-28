/**
 * @jest-environment node
 */
import { readinessIssues, activityGaps, questionGaps, MIN_DESCRIPTION_CHARS, type ReadinessCourse } from '@/lib/course-builder/readiness'
import { defaultActivityContent, type Question } from '@/lib/course-builder/schemas'
import { scoreQuiz, isAnswerCorrect, normaliseAnswerText } from '@/lib/course-builder/scoring'

const MEDIA = '3f1c2b4a-1111-4222-8333-444455556666'
const text = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })

function readyCourse(): ReadinessCourse {
  return {
    title: 'Course',
    description: 'd'.repeat(MIN_DESCRIPTION_CHARS),
    learningOutcomes: ['Name three triggers'],
    thumbnailMediaId: MEDIA,
    priceCents: 0,
    sections: [
      {
        id: 's1',
        title: 'Section',
        lessons: [
          {
            id: 'l1',
            title: 'Lesson',
            activities: [{ id: 'a1', title: 'Read', type: 'LESSON', content: { body: text('Hello') }, aiDraft: false }],
          },
        ],
      },
    ],
  }
}

describe('readinessIssues', () => {
  it('is empty for a complete course', () => {
    expect(readinessIssues(readyCourse())).toEqual([])
  })

  it('lists every course-level gap', () => {
    const c = { ...readyCourse(), description: 'short', learningOutcomes: [], thumbnailMediaId: null, sections: [] }
    const messages = readinessIssues(c).map((i) => i.message)
    expect(messages).toHaveLength(4)
  })

  it('points at the empty section, lesson and activity', () => {
    const c = readyCourse()
    c.sections.push({ id: 's2', title: 'Empty', lessons: [] })
    c.sections[0].lessons.push({ id: 'l2', title: 'No activities', activities: [] })
    c.sections[0].lessons[0].activities.push({ id: 'a2', title: 'Quiz', type: 'QUIZ', content: defaultActivityContent('QUIZ'), aiDraft: false })
    const issues = readinessIssues(c)
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sectionId: 's2' }),
        expect.objectContaining({ lessonId: 'l2' }),
        expect.objectContaining({ activityId: 'a2', message: expect.stringMatching(/at least one question/) }),
      ])
    )
  })

  it('blocks unreviewed AI drafts', () => {
    const c = readyCourse()
    c.sections[0].lessons[0].activities[0].aiDraft = true
    expect(readinessIssues(c)[0].message).toMatch(/AI draft/)
  })

  it('reports invalid stored content rather than crashing', () => {
    const c = readyCourse()
    c.sections[0].lessons[0].activities[0].content = { body: 'not a doc' }
    expect(readinessIssues(c)[0].message).toMatch(/invalid content/)
  })
})

describe('activityGaps', () => {
  it.each([
    ['LESSON', /no content/],
    ['VIDEO', /upload the video/],
    ['QUIZ', /at least one question/],
    ['REFLECTION', /reflection prompt/],
    ['JOURNAL', /journal prompt/],
    ['WORKSHEET', /worksheet field/],
    ['ASSIGNMENT', /instructions/],
    ['FLASHCARDS', /at least one card/],
  ] as const)('an empty %s explains what is missing', (type, pattern) => {
    expect(activityGaps(type, defaultActivityContent(type)).join(' ')).toMatch(pattern)
  })

  it('flags a checklist with no items and a card without a back', () => {
    expect(activityGaps('WORKSHEET', { fields: [{ id: 'f', label: 'L', kind: 'CHECKLIST', options: [' '], required: false }] })[0]).toMatch(/no items/)
    expect(activityGaps('FLASHCARDS', { cards: [{ id: 'c', front: 'f', back: '' }] })[0]).toMatch(/front and a back/)
  })
})

const mc: Question = { id: 'q1', kind: 'MULTIPLE_CHOICE', prompt: 'P', options: ['a', 'b', 'c'], correct: [1], acceptedAnswers: [], explanation: '' }
const ms: Question = { id: 'q2', kind: 'MULTI_SELECT', prompt: 'P', options: ['a', 'b', 'c'], correct: [0, 2], acceptedAnswers: [], explanation: '' }
const tf: Question = { id: 'q3', kind: 'TRUE_FALSE', prompt: 'P', options: [], correct: [0], acceptedAnswers: [], explanation: '' }
const fb: Question = { id: 'q4', kind: 'FILL_BLANK', prompt: 'P', options: [], correct: [], acceptedAnswers: ['Forgiveness', 'to forgive'], explanation: '' }

describe('questionGaps', () => {
  it('requires wording, two filled choices and a correct answer', () => {
    expect(questionGaps({ ...mc, prompt: ' ', options: ['a', ''], correct: [] })).toHaveLength(4)
    expect(questionGaps(mc)).toEqual([])
    expect(questionGaps({ ...fb, acceptedAnswers: [' '] })).toEqual(['add at least one accepted answer.'])
    expect(questionGaps({ ...tf, correct: [] })).toHaveLength(1)
  })
})

describe('scoring', () => {
  it('marks each kind deterministically', () => {
    expect(isAnswerCorrect(mc, { selected: [1] })).toBe(true)
    expect(isAnswerCorrect(mc, { selected: [1, 2] })).toBe(false)
    expect(isAnswerCorrect(ms, { selected: [2, 0] })).toBe(true)
    expect(isAnswerCorrect(ms, { selected: [0] })).toBe(false)
    expect(isAnswerCorrect(ms, { selected: [0, 0, 2] })).toBe(true)
    expect(isAnswerCorrect(tf, { selected: [0] })).toBe(true)
    expect(isAnswerCorrect(fb, { text: '  FORGIVENESS ' })).toBe(true)
    expect(isAnswerCorrect(fb, { text: 'To   Forgive' })).toBe(true)
    expect(isAnswerCorrect(fb, { text: '' })).toBe(false)
    expect(isAnswerCorrect(mc, undefined)).toBe(false)
  })

  it('rounds the percentage down so rounding never grants a pass', () => {
    const qs = [mc, ms, tf]
    const r = scoreQuiz(qs, { q1: { selected: [1] }, q2: { selected: [0, 2] }, q3: { selected: [1] } }, 67)
    expect(r).toMatchObject({ correct: 2, total: 3, percent: 66, passed: false })
    expect(r.perQuestion).toEqual({ q1: true, q2: true, q3: false })
  })

  it('never passes an empty quiz', () => {
    expect(scoreQuiz([], {}, 0).passed).toBe(false)
  })

  it('normalises answer text', () => {
    expect(normaliseAnswerText('  A\tB  ')).toBe('a b')
  })
})
