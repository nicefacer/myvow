/**
 * @jest-environment node
 */
import {
  ACTIVITY_TYPES,
  defaultActivityContent,
  parseActivityContent,
  courseUpdateSchema,
  courseJsonSchema,
  questionSchema,
  reorderSchema,
  maxCoursePriceCents,
  allowedCourseCurrencies,
  COURSE_JSON_SCHEMA_VERSION,
} from '@/lib/course-builder/schemas'

describe('activity content', () => {
  it.each(ACTIVITY_TYPES)('%s has a default body that validates', (type) => {
    const content = defaultActivityContent(type)
    expect(parseActivityContent(type, content)).toEqual({ ok: true, content })
  })

  it('rejects a lesson whose body is not a TipTap document', () => {
    const r = parseActivityContent('LESSON', { body: '<p>html</p>' })
    expect(r.ok).toBe(false)
  })

  it('sanitises rich text inside activity bodies', () => {
    const r = parseActivityContent('LESSON', {
      body: { type: 'doc', content: [{ type: 'paragraph', attrs: { onclick: 'x' }, content: [{ type: 'text', text: 'hi' }] }] },
    })
    expect(r.ok).toBe(true)
    if (r.ok) expect((r.content as any).body.content[0].attrs).toBeUndefined()
  })

  it('bounds list sizes', () => {
    const cards = Array.from({ length: 201 }, (_, i) => ({ id: `c${i}`, front: 'f', back: 'b' }))
    expect(parseActivityContent('FLASHCARDS', { cards }).ok).toBe(false)
  })

  it('rejects malformed item ids', () => {
    expect(parseActivityContent('JOURNAL', { prompts: [{ id: '../x', text: 'hi' }] }).ok).toBe(false)
  })

  it('requires a uuid for a video file', () => {
    expect(parseActivityContent('VIDEO', { mediaId: 'https://youtube.com/x' }).ok).toBe(false)
    expect(parseActivityContent('VIDEO', { mediaId: null }).ok).toBe(true)
  })

  it('reports where the problem is', () => {
    const r = parseActivityContent('QUIZ', { questions: [{ id: 'q1', kind: 'NOPE', prompt: 'x' }] })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/questions\.0\.kind/)
  })
})

describe('questionSchema', () => {
  const base = { id: 'q1', prompt: 'Which?', options: ['a', 'b'], acceptedAnswers: [], explanation: '' }

  it('rejects a correct answer that points past the choices', () => {
    expect(questionSchema.safeParse({ ...base, kind: 'MULTIPLE_CHOICE', correct: [2] }).success).toBe(false)
  })

  it('allows only one correct answer for single-answer kinds', () => {
    expect(questionSchema.safeParse({ ...base, kind: 'MULTIPLE_CHOICE', correct: [0, 1] }).success).toBe(false)
    expect(questionSchema.safeParse({ ...base, kind: 'MULTI_SELECT', correct: [0, 1] }).success).toBe(true)
  })

  it('treats true/false as two implicit choices', () => {
    expect(questionSchema.safeParse({ ...base, options: [], kind: 'TRUE_FALSE', correct: [1] }).success).toBe(true)
    expect(questionSchema.safeParse({ ...base, options: [], kind: 'TRUE_FALSE', correct: [2] }).success).toBe(false)
  })
})

describe('courseUpdateSchema', () => {
  it('requires the version the client last saw', () => {
    expect(courseUpdateSchema.safeParse({ title: 'Hello' }).success).toBe(false)
    expect(courseUpdateSchema.safeParse({ title: 'Hello', expectedVersion: 3 }).success).toBe(true)
  })

  it('refuses a negative or absurd price', () => {
    expect(courseUpdateSchema.safeParse({ expectedVersion: 1, priceCents: -1 }).success).toBe(false)
    expect(courseUpdateSchema.safeParse({ expectedVersion: 1, priceCents: maxCoursePriceCents() + 1 }).success).toBe(false)
    expect(courseUpdateSchema.safeParse({ expectedVersion: 1, priceCents: 4999 }).success).toBe(true)
  })

  it('accepts only enabled currencies', () => {
    expect(courseUpdateSchema.safeParse({ expectedVersion: 1, currency: 'USD' }).success).toBe(true)
    expect(courseUpdateSchema.safeParse({ expectedVersion: 1, currency: 'XYZ' }).success).toBe(false)
    expect(courseUpdateSchema.safeParse({ expectedVersion: 1, currency: 'usd' }).success).toBe(false)
  })
})

describe('deployment settings', () => {
  it('reads the price ceiling from env with a safe default', () => {
    expect(maxCoursePriceCents({} as NodeJS.ProcessEnv)).toBe(500_000)
    expect(maxCoursePriceCents({ COURSE_MAX_PRICE_CENTS: '100000' } as unknown as NodeJS.ProcessEnv)).toBe(100_000)
    expect(maxCoursePriceCents({ COURSE_MAX_PRICE_CENTS: 'abc' } as unknown as NodeJS.ProcessEnv)).toBe(500_000)
  })

  it('reads the currency list from env and ignores junk', () => {
    expect(allowedCourseCurrencies({} as NodeJS.ProcessEnv)).toEqual(['USD'])
    expect(allowedCourseCurrencies({ NEXT_PUBLIC_COURSE_CURRENCIES: 'usd, ngn,,bad1' } as unknown as NodeJS.ProcessEnv)).toEqual(['USD', 'NGN'])
  })
})

describe('reorderSchema', () => {
  it('needs the parent for lessons and activities', () => {
    expect(reorderSchema.safeParse({ level: 'lesson', expectedVersion: 1, orderedIds: [] }).success).toBe(false)
    expect(reorderSchema.safeParse({ level: 'section', expectedVersion: 1, orderedIds: [] }).success).toBe(true)
  })
})

describe('courseJsonSchema', () => {
  it('matches the brief example shape', () => {
    const parsed = courseJsonSchema.safeParse({
      schemaVersion: COURSE_JSON_SCHEMA_VERSION,
      course: {
        title: 'Managing Anxiety',
        sections: [{ title: 'Understanding Anxiety', lessons: [{ title: 'What is Anxiety?', activities: [{ type: 'QUIZ', title: 'Check', content: {} }] }] }],
      },
    })
    expect(parsed.success).toBe(true)
  })

  it('rejects an unknown schema version', () => {
    expect(courseJsonSchema.safeParse({ schemaVersion: 99, course: { title: 'Managing Anxiety' } }).success).toBe(false)
  })
})
