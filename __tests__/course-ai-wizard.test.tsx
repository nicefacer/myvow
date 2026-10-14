import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AiCourseWizard } from '@/components/course-builder/AiCourseWizard'

const push = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const outline = {
  title: 'Rebuilding Trust',
  description: 'A course.',
  learningOutcomes: ['Name what broke trust'],
  sections: [
    { title: 'Foundations', lessons: [{ title: 'Why trust breaks', summary: 'Anatomy', estimatedMinutes: 20, objectives: [] }, { title: 'Owning it', summary: 'Responsibility', estimatedMinutes: 20, objectives: [] }] },
  ],
}

let bodies: Record<string, any>
beforeEach(() => {
  bodies = {}
  push.mockReset()
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    bodies[url] = JSON.parse(String(init?.body))
    const data = url.endsWith('/outline') ? { outline } : { courseId: 'c1', jobId: 'j1' }
    return { ok: true, status: 200, json: async () => data } as Response
  }) as any
})

describe('AiCourseWizard', () => {
  it('plans, lets the coach edit the outline, then builds with the chosen activities', async () => {
    render(<AiCourseWizard onClose={() => undefined} />)
    fireEvent.change(screen.getByLabelText('What should the course teach?'), { target: { value: 'Help couples rebuild trust after betrayal.' } })
    fireEvent.change(screen.getByLabelText('Sections'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: /Plan the course/ }))
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Rebuilding Trust'))
    expect(bodies['/api/coach/courses/ai/outline']).toMatchObject({ sectionCount: 2, lessonsPerSection: 3, audience: 'Couples' })

    fireEvent.change(screen.getByLabelText('Lesson 1 title'), { target: { value: 'Why trust breaks down' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove lesson 2' }))
    fireEvent.click(screen.getByLabelText(/Flashcards/))
    expect(screen.getByText(/1 lesson and 3 activities will be drafted/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Build this course/ }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/coach/provider-dashboard/courses/c1'))
    const build = bodies['/api/coach/courses/ai/build']
    expect(build.outline.sections[0].lessons.map((l: any) => l.title)).toEqual(['Why trust breaks down'])
    expect(build.activityTypes.sort()).toEqual(['FLASHCARDS', 'QUIZ', 'REFLECTION'])
    expect(build.wordsPerLesson).toBe(800)
  })

  it('will not plan from an empty request', () => {
    render(<AiCourseWizard onClose={() => undefined} />)
    expect(screen.getByRole('button', { name: /Plan the course/ })).toBeDisabled()
  })
})
