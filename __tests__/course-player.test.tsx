import { fireEvent, render, screen } from '@testing-library/react'
import { CoursePlayer } from '@/components/course-builder/CoursePlayer'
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
  it('scores a quiz and reports completion to the caller', () => {
    const onActivityComplete = jest.fn()
    render(<CoursePlayer course={course()} callbacks={{ onActivityComplete }} />)
    const check = screen.getByRole('button', { name: 'Check answers' })
    expect(check).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Consistency'))
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: '  Patient ' } })
    fireEvent.click(check)
    expect(screen.getByText(/You scored 2 of 2 \(100%\)\. You passed\./)).toBeInTheDocument()
    expect(onActivityComplete).toHaveBeenCalledWith('a1', { percent: 100, passed: true })
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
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
