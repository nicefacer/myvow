import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CourseBuilder } from '@/components/course-builder/CourseBuilder'
import type { BuilderCourse } from '@/components/course-builder/types'

jest.mock('next/link', () => ({ __esModule: true, default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))

const COURSE = '11111111-1111-4111-8111-111111111111'
const SECTION = '22222222-2222-4222-8222-222222222222'

function course(over: Partial<BuilderCourse> = {}): BuilderCourse {
  return {
    id: COURSE,
    slug: 'c',
    title: 'Rebuilding Trust',
    subtitle: null,
    description: '',
    category: null,
    audience: null,
    thumbnailMediaId: null,
    learningOutcomes: [],
    priceCents: 0,
    currency: 'USD',
    status: 'DRAFT',
    visibility: 'PRIVATE',
    version: 1,
    publishedAt: null,
    updatedAt: new Date().toISOString(),
    sections: [],
    ...over,
  }
}

type Call = { url: string; method: string; body: any }
let calls: Call[]
let server: BuilderCourse

beforeEach(() => {
  calls = []
  server = course()
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, method, body })
    const ok = (data: unknown, status = 200) => ({ ok: true, status, json: async () => data }) as Response
    if (method === 'GET' && url.endsWith('/ai/jobs')) return ok({ build: null, review: null })
    if (method === 'GET') return ok({ course: server, readiness: [], lockedReason: null })
    if (url.endsWith('/sections') && method === 'POST') {
      server = {
        ...server,
        version: server.version + 1,
        sections: [...server.sections, { id: SECTION, courseId: COURSE, title: body.title, description: null, position: 0, lessons: [] }],
      }
      return ok({ version: server.version, section: server.sections[0] }, 201)
    }
    if (method === 'PATCH') {
      if (body.expectedVersion !== server.version) return { ok: false, status: 409, json: async () => ({ error: 'stale' }) } as Response
      server = { ...server, ...body, version: server.version + 1 }
      return ok({ version: server.version })
    }
    return ok({})
  }) as any
})

describe('CourseBuilder', () => {
  it('shows the readiness checklist for a new course', () => {
    render(<CourseBuilder initialCourse={course()} initialLockedReason={null} />)
    expect(screen.getByText(/things to finish before review/)).toBeInTheDocument()
    expect(screen.getByText('Add at least one section.')).toBeInTheDocument()
  })

  it('adds a section with the current version, then reloads and selects it', async () => {
    render(<CourseBuilder initialCourse={course()} initialLockedReason={null} />)
    fireEvent.click(screen.getByRole('button', { name: /Add section/ }))
    await waitFor(() => expect(screen.getByLabelText('Section title')).toHaveValue('Section 1'))
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.url).toBe(`/api/coach/courses/${COURSE}/sections`)
    expect(post.body).toEqual({ title: 'Section 1', expectedVersion: 1 })
    expect(calls.some((c) => c.method === 'GET' && c.url === `/api/coach/courses/${COURSE}`)).toBe(true)
  })

  it('autosaves course details after a pause, carrying the version forward', async () => {
    jest.useFakeTimers()
    try {
      render(<CourseBuilder initialCourse={course()} initialLockedReason={null} />)
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Rebuilding Trust Together' } })
      expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0)
      await act(async () => {
        jest.advanceTimersByTime(1300)
      })
      await act(async () => {
        await Promise.resolve()
      })
      const patch = calls.find((c) => c.method === 'PATCH')!
      expect(patch.body).toEqual({ title: 'Rebuilding Trust Together', expectedVersion: 1 })
      fireEvent.change(screen.getByLabelText('Subtitle'), { target: { value: 'A 6-week path' } })
      await act(async () => {
        jest.advanceTimersByTime(1300)
      })
      await act(async () => {
        await Promise.resolve()
      })
      const second = calls.filter((c) => c.method === 'PATCH')[1]
      expect(second.body.expectedVersion).toBe(2)
    } finally {
      jest.useRealTimers()
    }
  })

  it('is read-only with an explanation while locked', () => {
    render(<CourseBuilder initialCourse={course({ status: 'IN_REVIEW' })} initialLockedReason="This course is waiting for review." />)
    expect(screen.getByText('This course is waiting for review.')).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Add section/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })

  it('switches to the course map', () => {
    render(
      <CourseBuilder
        initialCourse={course({ sections: [{ id: SECTION, courseId: COURSE, title: 'Foundations', description: null, position: 0, lessons: [] }] })}
        initialLockedReason={null}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /Map/ }))
    expect(screen.getByText('No lessons yet')).toBeInTheDocument()
  })

  it('edits a quiz and autosaves the activity body', async () => {
    const ACT = '44444444-4444-4444-8444-444444444444'
    const LES = '55555555-5555-4555-8555-555555555555'
    const withQuiz = course({
      sections: [
        {
          id: SECTION,
          courseId: COURSE,
          title: 'Foundations',
          description: null,
          position: 0,
          lessons: [
            {
              id: LES,
              sectionId: SECTION,
              title: 'Lesson one',
              summary: null,
              lessonType: 'STANDARD',
              estimatedMinutes: 0,
              position: 0,
              activities: [{ id: ACT, lessonId: LES, type: 'QUIZ', title: 'Check in', position: 0, aiDraft: true, content: { instructions: '', passMarkPct: 70, shuffleQuestions: false, questions: [] } }],
            },
          ],
        },
      ],
    })
    server = withQuiz
    ;(global.fetch as jest.Mock).mockImplementation(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, method: init?.method ?? 'GET', body })
      if (url.endsWith('/ai/jobs')) return { ok: true, status: 200, json: async () => ({ build: null, review: null }) } as Response
      return { ok: true, status: 200, json: async () => ({ version: 2, activity: { id: ACT } }) } as Response
    })
    jest.useFakeTimers()
    try {
      render(<CourseBuilder initialCourse={withQuiz} initialLockedReason={null} />)
      await act(async () => {
        fireEvent.click(screen.getByText('Check in'))
      })
      expect(screen.getByText(/This is an AI draft/)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /Add question/ }))
      fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'What rebuilds trust?' } })
      await act(async () => {
        jest.advanceTimersByTime(1300)
      })
      await act(async () => {
        await Promise.resolve()
      })
      const patch = calls.find((c) => c.method === 'PATCH')!
      expect(patch.url).toBe(`/api/coach/courses/${COURSE}/activities/${ACT}`)
      expect(patch.body.content.questions[0]).toMatchObject({ kind: 'MULTIPLE_CHOICE', prompt: 'What rebuilds trust?', options: ['', ''] })
      expect(patch.body.expectedVersion).toBe(1)
    } finally {
      jest.useRealTimers()
    }
  })
})
