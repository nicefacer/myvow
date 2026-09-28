/**
 * @jest-environment node
 */
import {
  blocksToDoc,
  outlineOutputSchema,
  toActivityContent,
  toQuestions,
  GENERATABLE_TYPES,
} from '@/lib/course-builder/ai-schemas'
import { parseActivityContent } from '@/lib/course-builder/schemas'
import { countSyllables, readability, targetGrade } from '@/lib/course-builder/readability'

describe('blocksToDoc', () => {
  it('maps every block kind onto allow-listed nodes', () => {
    const doc = blocksToDoc([
      { kind: 'learningObjective', text: 'Name one trigger' },
      { kind: 'heading', text: 'Why it matters' },
      { kind: 'paragraph', text: 'Trust grows slowly.' },
      { kind: 'bullets', items: ['Listen', 'Repeat back'] },
      { kind: 'numbered', text: 'Steps:', items: ['Pause', 'Pray'] },
      { kind: 'reflection', text: 'When did you feel heard?' },
      { kind: 'journalPrompt', text: 'Write about today.' },
      { kind: 'homework', text: 'Try this', items: ['Daily check-in'] },
      { kind: 'callout', text: 'Take your time.' },
      { kind: 'scripture', text: 'Ephesians 4:32 invites kindness.' },
    ])
    expect(doc.content.map((n) => n.type)).toEqual([
      'learningObjective',
      'heading',
      'paragraph',
      'bulletList',
      'paragraph',
      'orderedList',
      'reflectionBlock',
      'journalPrompt',
      'homework',
      'callout',
      'callout',
    ])
    expect(doc.content.at(-1)?.attrs).toEqual({ tone: 'scripture' })
    expect(doc.content[8].content?.map((n) => n.type)).toEqual(['paragraph', 'bulletList'])
  })

  it('never turns model text into markup', () => {
    const doc = blocksToDoc([{ kind: 'paragraph', text: '<script>alert(1)</script>' }])
    expect(doc.content[0].content?.[0]).toEqual({ type: 'text', text: '<script>alert(1)</script>' })
  })

  it('skips empty blocks and refuses an empty lesson', () => {
    expect(blocksToDoc([{ kind: 'heading', text: '' }, { kind: 'paragraph', text: 'ok' }]).content).toHaveLength(1)
    expect(() => blocksToDoc([{ kind: 'bullets', items: [] }])).toThrow(/empty/)
  })
})

describe('toQuestions', () => {
  it('keeps complete questions and drops ones nobody could pass', () => {
    const qs = toQuestions([
      { kind: 'MULTIPLE_CHOICE', prompt: 'Good', options: ['a', 'b', 'c'], correct: [1], explanation: 'x' },
      { kind: 'MULTIPLE_CHOICE', prompt: 'Out of range', options: ['a', 'b'], correct: [5] },
      { kind: 'MULTIPLE_CHOICE', prompt: 'Two correct', options: ['a', 'b'], correct: [0, 1] },
      { kind: 'MULTIPLE_CHOICE', prompt: 'No answer', options: ['a', 'b'], correct: [] },
      { kind: 'TRUE_FALSE', prompt: 'TF', options: ['ignored'], correct: [0] },
      { kind: 'FILL_BLANK', prompt: 'Love is ___', acceptedAnswers: ['patient', ' '] },
      { kind: 'FILL_BLANK', prompt: 'Nothing accepted', acceptedAnswers: [] },
      { kind: 'MULTI_SELECT', prompt: 'Pick two', options: ['a', '', 'b', 'c'], correct: [0, 0, 2] },
    ])
    expect(qs.map((q) => q.prompt)).toEqual(['Good', 'TF', 'Love is ___', 'Pick two'])
    expect(qs[1].options).toEqual([])
    expect(qs[2].acceptedAnswers).toEqual(['patient'])
    expect(qs[3].correct).toEqual([0, 2])
    expect(new Set(qs.map((q) => q.id)).size).toBe(4)
  })
})

describe('toActivityContent', () => {
  const outputs: Record<string, unknown> = {
    LESSON: { blocks: [{ kind: 'paragraph', text: 'Hello' }] },
    QUIZ: { questions: [{ kind: 'TRUE_FALSE', prompt: 'Is it?', correct: [1] }] },
    REFLECTION: { intro: 'Pause.', prompts: ['How do you feel?'], selfAssessment: ['I listen well'] },
    JOURNAL: { prompts: ['Write freely'] },
    WORKSHEET: { instructions: 'Fill this in', fields: [{ label: 'Goals', kind: 'CHECKLIST', options: [] }, { label: 'Why', kind: 'LONG_TEXT' }] },
    ASSIGNMENT: { instructions: [{ kind: 'homework', text: 'Do this' }], dueDaysAfterEnrollment: 7 },
    FLASHCARDS: { cards: [{ front: 'Grace', back: 'Unearned favour' }] },
  }

  it.each(['LESSON', ...GENERATABLE_TYPES] as const)('%s output becomes valid content', (type) => {
    const content = toActivityContent(type, outputs[type])
    expect(parseActivityContent(type, content)).toEqual({ ok: true, content })
  })

  it('turns an empty checklist into a long answer rather than an unusable field', () => {
    const c = toActivityContent('WORKSHEET', outputs.WORKSHEET) as any
    expect(c.fields[0].kind).toBe('LONG_TEXT')
  })

  it('refuses a quiz with no usable questions', () => {
    expect(() => toActivityContent('QUIZ', { questions: [{ kind: 'MULTIPLE_CHOICE', prompt: 'x', options: ['a'], correct: [0] }] })).toThrow(/complete/)
  })

  it('refuses output of the wrong shape', () => {
    expect(() => toActivityContent('FLASHCARDS', { cards: [] })).toThrow()
    expect(() => toActivityContent('JOURNAL', { prompts: 'not a list' })).toThrow()
  })
})

describe('outlineOutputSchema', () => {
  const lesson = { title: 'L', summary: 'S', estimatedMinutes: 20, objectives: ['o'] }
  it('accepts a sensible outline and repairs a bad duration', () => {
    const parsed = outlineOutputSchema.parse({
      title: 'Course',
      description: 'D',
      learningOutcomes: ['Do x'],
      sections: [{ title: 'S1', lessons: [{ ...lesson, estimatedMinutes: 'soon' }] }],
    })
    expect(parsed.sections[0].lessons[0].estimatedMinutes).toBe(20)
  })
  it('bounds the size of a course', () => {
    const tooMany = { title: 'C', description: 'D', learningOutcomes: ['x'], sections: Array.from({ length: 13 }, () => ({ title: 'S', lessons: [lesson] })) }
    expect(outlineOutputSchema.safeParse(tooMany).success).toBe(false)
  })
})

describe('readability', () => {
  it('counts syllables', () => {
    expect(countSyllables('the')).toBe(1)
    expect(countSyllables('marriage')).toBe(2)
    expect(countSyllables('reconciliation')).toBeGreaterThanOrEqual(5)
    expect(countSyllables('')).toBe(0)
  })
  it('scores dense text above plain text', () => {
    const plain = readability('We talk. We listen. We try again. Love is kind.')
    const dense = readability('Reconciliation necessitates intentional, compassionate communication, notwithstanding considerable interpersonal apprehension and institutional ambivalence.')
    expect(plain.grade).toBeLessThan(dense.grade)
    expect(readability('').words).toBe(0)
  })
  it('targets grade 8 for general audiences and higher for professionals, tunable', () => {
    expect(targetGrade('Couples', {} as NodeJS.ProcessEnv)).toBe(8)
    expect(targetGrade('Pastors and counselors', {} as NodeJS.ProcessEnv)).toBe(14)
    expect(targetGrade('Couples', { COURSE_READING_GRADE_GENERAL: '6' } as unknown as NodeJS.ProcessEnv)).toBe(6)
  })
})
