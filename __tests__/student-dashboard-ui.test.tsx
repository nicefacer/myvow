import { render, screen } from '@testing-library/react'

// Loaders are mocked: no network, no database.
const requireUser = jest.fn()
jest.mock('@/lib/session', () => ({ requireUser: (...a: unknown[]) => requireUser(...a) }))
const myCoaches = jest.fn()
const assertHasCoach = jest.fn()
jest.mock('@/lib/coach/my-coaches', () => ({
  myCoaches: (...a: unknown[]) => myCoaches(...a),
  assertHasCoach: (...a: unknown[]) => assertHasCoach(...a),
}))
const coachStudentHub = jest.fn()
jest.mock('@/lib/coach/student-hub', () => ({
  coachStudentHub: (...a: unknown[]) => coachStudentHub(...a),
}))
const notFound = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND')
})
jest.mock('next/navigation', () => ({ notFound: () => notFound() }))
jest.mock('@/components/coach/MessageCoachPanel', () => ({
  MessageCoachPanel: ({ coachUserId }: { coachUserId: string }) => (
    <button data-testid="message-coach" data-coach={coachUserId}>
      Message
    </button>
  ),
}))

import MyCoachesPage from '@/app/client/dashboard/my-coaches/page'
import MyCoachHubPage from '@/app/client/dashboard/my-coaches/[handle]/page'

const coachA = { coachProfileId: 'p1', handle: 'jane-doe', displayName: 'Jane Doe', avatar: null }
const coachB = { coachProfileId: 'p2', handle: 'sam-lee', displayName: 'Sam Lee', avatar: null }

const hub = (over: Record<string, unknown> = {}) => ({
  coachUserId: 'coach-user-1',
  counselorId: 'cn-1',
  sessionCount: 2,
  courses: [
    { courseId: 'course-1', title: 'Rebuilding Trust', subtitle: null, thumbnailMediaId: null },
    { courseId: 'course-2', title: 'Daily Prayer', subtitle: null, thumbnailMediaId: null },
  ],
  forum: { id: 'forum-1', name: 'Jane Community', isMember: true },
  upcomingAppointments: [],
  pendingBookings: [],
  ...over,
})

describe('Student dashboard (Slice 19 Task 3)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    requireUser.mockResolvedValue({ id: 'u1' })
  })

  describe('my-coaches list', () => {
    it("renders the client's coaches, each linking to its hub", async () => {
      myCoaches.mockResolvedValue([coachA, coachB])
      render(await MyCoachesPage())
      expect(myCoaches).toHaveBeenCalledWith('u1')
      expect(screen.getByText('Jane Doe')).toBeInTheDocument()
      expect(screen.getByText('Sam Lee')).toBeInTheDocument()
      const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
      expect(hrefs).toContain('/client/dashboard/my-coaches/jane-doe')
      expect(hrefs).toContain('/client/dashboard/my-coaches/sam-lee')
    })

    it('shows a friendly empty state linking to meet-your-coach', async () => {
      myCoaches.mockResolvedValue([])
      render(await MyCoachesPage())
      expect(screen.getByText(/haven't engaged a coach yet/i)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /Meet your coach/i })).toHaveAttribute(
        'href',
        '/client/dashboard/meet-your-coach'
      )
    })
  })

  describe('my-coaches/[handle] hub', () => {
    const params = (handle: string) => ({ params: Promise.resolve({ handle }) })

    it('renders the link sections for an engaged coach', async () => {
      assertHasCoach.mockResolvedValue(coachA)
      coachStudentHub.mockResolvedValue(hub())
      render(await MyCoachHubPage(params('jane-doe')))

      expect(assertHasCoach).toHaveBeenCalledWith('u1', 'jane-doe')
      expect(coachStudentHub).toHaveBeenCalledWith('u1', 'p1')
      expect(screen.getByRole('heading', { name: 'Jane Doe' })).toBeInTheDocument()

      const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
      // sessions -> existing counseling entry
      expect(hrefs).toContain('/counseling/consent/cn-1')
      // enrolled courses -> existing student player
      expect(hrefs).toContain('/client/dashboard/courses/course-1')
      expect(hrefs).toContain('/client/dashboard/courses/course-2')
      // forum -> existing client forum route
      expect(hrefs).toContain('/client/dashboard/coach-forums/forum-1')
      // message coach -> existing 1:1 conversation panel
      expect(screen.getByTestId('message-coach')).toHaveAttribute('data-coach', 'coach-user-1')
      expect(screen.getByText(/2 sessions with Jane Doe/)).toBeInTheDocument()
    })

    it('handles a coach with no courses, no forum membership and no counselor', async () => {
      assertHasCoach.mockResolvedValue(coachA)
      coachStudentHub.mockResolvedValue(
        hub({
          counselorId: null,
          sessionCount: 0,
          courses: [],
          forum: { id: 'forum-1', name: 'Jane Community', isMember: false },
        })
      )
      render(await MyCoachHubPage(params('jane-doe')))
      const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
      expect(hrefs.some((h) => h?.startsWith('/client/dashboard/courses/'))).toBe(false)
      expect(hrefs.some((h) => h?.startsWith('/client/dashboard/coach-forums/'))).toBe(false)
      expect(hrefs.some((h) => h?.startsWith('/counseling/'))).toBe(false)
      expect(screen.getByText(/not enrolled in any/i)).toBeInTheDocument()
      expect(screen.getByText(/invite-only/i)).toBeInTheDocument()
    })

    it('404s (notFound) for a coach the client has not engaged, loading nothing', async () => {
      assertHasCoach.mockRejectedValue(Object.assign(new Error('Coach not found.'), { status: 404 }))
      await expect(MyCoachHubPage(params('stranger'))).rejects.toThrow('NEXT_NOT_FOUND')
      expect(notFound).toHaveBeenCalledTimes(1)
      expect(coachStudentHub).not.toHaveBeenCalled()
    })

    it('does not swallow unexpected errors as 404', async () => {
      assertHasCoach.mockRejectedValue(new Error('db down'))
      await expect(MyCoachHubPage(params('jane-doe'))).rejects.toThrow('db down')
      expect(notFound).not.toHaveBeenCalled()
    })
  })
})
