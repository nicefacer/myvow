import { act, fireEvent, render, screen } from '@testing-library/react'
import { CoursePlayer, previewBackend, type PlayerBackend } from '@/components/course-builder/CoursePlayer'
import type { BuilderCourse } from '@/components/course-builder/types'

function course(): BuilderCourse {
  return {
    id: 'c',
    slug: 's',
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
    updatedAt: '',
    sections: [
      {
        id: 's1',
        courseId: 'c',
        title: 'Foundations',
        description: null,
        position: 0,
        lessons: [
          {
            id: 'l1',
            sectionId: 's1',
            title: 'Lesson one',
            summary: null,
            lessonType: 'STANDARD',
            estimatedMinutes: 10,
            position: 0,
            activities: [
              {
                id: 'a1',
                lessonId: 'l1',
                type: 'QUIZ',
                title: 'Check in',
                position: 0,
                aiDraft: false,
                content: {
                  passMarkPct: 50,
                  questions: [
                    { id: 'q1', kind: 'MULTIPLE_CHOICE', prompt: 'Trust grows through?', options: ['Secrecy', 'Consistency'], correct: [1], acceptedAnswers: [], explanation: 'Small kept promises.' },
                    { id: 'q2', kind: 'FILL_BLANK', prompt: 'Love is ___', options: [], correct: [], acceptedAnswers: ['patient'], explanation: '' },
                  ],
                },
              },
              { id: 'a2', lessonId: 'l1', type: 'FLASHCARDS', title: 'Cards', position: 1, aiDraft: false, content: { cards: [{ id: 'c1', front: 'Front side', back: 'Back side' }] } },
            ],
          },
          { id: 'l2', sectionId: 's1', title: 'Lesson two', summary: 'Next steps', lessonType: 'STANDARD', estimatedMinutes: 0, position: 1, activities: [] },
        ],
      },
    ],
  }
}

describe('CoursePlayer', () => {
  it('scores a quiz through the backend and shows the result', async () => {
    const c = course()
    const preview = previewBackend(c)
    const submitQuiz = jest.fn(preview.submitQuiz)
    const backend: PlayerBackend = { ...preview, submitQuiz }
    render(<CoursePlayer course={c} backend={backend} />)
    const check = screen.getByRole('button', { name: 'Check answers' })
    expect(check).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Consistency'))
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: '  Patient ' } })
    fireEvent.click(check)
    expect(await screen.findByText(/You scored 2 of 2 \(100%\)\. You passed\./)).toBeInTheDocument()
    expect(submitQuiz).toHaveBeenCalledWith('a1', { q1: { selected: [1] }, q2: { text: '  Patient ' } })
    expect(screen.getByText(/Small kept promises/)).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
  })

  it('resumes from saved progress and marks a completed course', () => {
    render(<CoursePlayer course={course()} initialProgress={{ a1: { scorePct: 100, passed: true }, a2: { scorePct: null, passed: null } }} initiallyComplete />)
    // Nothing left to do anywhere: start at the beginning.
    expect(screen.getByRole('heading', { level: 1, name: 'Lesson one' })).toBeInTheDocument()
    expect(screen.getByText(/You have completed this course/)).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
  })

  it('resumes at the first lesson with unfinished work', () => {
    const c = course()
    c.sections[0].lessons[1].activities = [{ id: 'a3', lessonId: 'l2', type: 'FLASHCARDS', title: 'More cards', position: 0, aiDraft: false, content: { cards: [{ id: 'x', front: 'F', back: 'B' }] } }]
    render(<CoursePlayer course={c} initialProgress={{ a1: { scorePct: 100, passed: true }, a2: { scorePct: null, passed: null } }} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Lesson two' })).toBeInTheDocument()
  })

  it('does not count a failed quiz as done', () => {
    render(<CoursePlayer course={course()} initialProgress={{ a1: { scorePct: 20, passed: false } }} />)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByText('Your best score so far: 20%.')).toBeInTheDocument()
  })

  it('autosaves written answers as drafts and submits them', async () => {
    jest.useFakeTimers()
    try {
      const c = course()
      c.sections[0].lessons[0].activities = [
        { id: 'j1', lessonId: 'l1', type: 'JOURNAL', title: 'Journal', position: 0, aiDraft: false, content: { prompts: [{ id: 'p1', text: 'What are you grateful for?' }] } },
      ]
      const saveAnswers = jest.fn(async () => ({ courseComplete: true }))
      render(<CoursePlayer course={c} backend={{ ...previewBackend(c), saveAnswers }} initialResponses={{ j1: { text: { p1: 'Earlier draft' } } }} />)
      const box = screen.getByLabelText('What are you grateful for?')
      expect(box).toHaveValue('Earlier draft')
      expect(screen.getByText(/Your journal is private/)).toBeInTheDocument()
      fireEvent.change(box, { target: { value: 'My family' } })
      await act(async () => {
        jest.advanceTimersByTime(1600)
      })
      expect(saveAnswers).toHaveBeenCalledWith('j1', { text: { p1: 'My family' }, ratings: {}, checks: {} }, false)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Save journal entry' }))
      })
      expect(saveAnswers).toHaveBeenLastCalledWith('j1', expect.objectContaining({ text: { p1: 'My family' } }), true)
      expect(screen.getByText(/You have completed this course/)).toBeInTheDocument()
    } finally {
      jest.useRealTimers()
    }
  })

  it('flips flashcards and navigates between lessons', () => {
    render(<CoursePlayer course={course()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show back' }))
    expect(screen.getByText('Back side')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Next lesson/ }))
    expect(screen.getByRole('heading', { level: 1, name: 'Lesson two' })).toBeInTheDocument()
    expect(screen.getByText('This lesson has no activities yet.')).toBeInTheDocument()
  })

  it('says so when a course has no lessons', () => {
    render(<CoursePlayer course={{ ...course(), sections: [] }} />)
    expect(screen.getByText('This course has no lessons yet.')).toBeInTheDocument()
  })
})
