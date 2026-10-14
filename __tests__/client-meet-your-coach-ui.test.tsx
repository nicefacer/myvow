import { render, screen } from '@testing-library/react'

// Loaders are mocked: no network, no database.
const getCoaches = jest.fn()
jest.mock('@/lib/coach-directory', () => ({
  ...jest.requireActual('@/lib/coach-directory'),
  getCoaches: (...a: unknown[]) => getCoaches(...a),
}))
const myCoaches = jest.fn()
jest.mock('@/lib/coach/my-coaches', () => ({
  myCoaches: (...a: unknown[]) => myCoaches(...a),
}))

import { MeetYourCoachPanel } from '@/components/coach/MeetYourCoachPanel'
import { CoachingDashboardCard } from '@/components/coach/CoachingDashboardCard'

const coach = (over: Record<string, unknown>) => ({
  id: 'c1',
  handle: 'jane-doe',
  name: 'Jane Doe',
  title: 'Marriage counsellor',
  avatar: '',
  cover: '',
  rating: 4.8,
  reviews: 3,
  price: '$80',
  location: 'Austin, TX',
  languages: ['English'],
  specialties: ['Marriage'],
  acceptingClients: true,
  isBoosted: false,
  about: 'About',
  services: [],
  testimonials: [],
  ...over,
})

describe('Meet your coach inside the client dashboard (Slice 19 Task 2)', () => {
  beforeEach(() => jest.clearAllMocks())

  it('renders the marketplace listing from the loader, linking inside the dashboard', async () => {
    getCoaches.mockResolvedValue({
      coaches: [coach({}), coach({ id: 'c2', handle: 'sam-lee', name: 'Sam Lee' })],
      usingSamples: false,
    })

    const ui = await MeetYourCoachPanel({
      embedded: true,
      basePath: '/client/dashboard/meet-your-coach',
    })
    render(ui)

    expect(screen.getByText('Jane Doe')).toBeInTheDocument()
    expect(screen.getByText('Sam Lee')).toBeInTheDocument()
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    // Each storefront link carries the directory position the visitor saw, so
    // the storefront can record a SEARCH_CLICK there (Slice 22, spec 6.1).
    expect(hrefs).toContain('/client/dashboard/meet-your-coach/jane-doe?pos=1')
    expect(hrefs).toContain('/client/dashboard/meet-your-coach/sam-lee?pos=2')
    expect(hrefs.some((h) => h?.startsWith('/coach/'))).toBe(false)
  })

  it('keeps the public storefront links by default', async () => {
    getCoaches.mockResolvedValue({ coaches: [coach({})], usingSamples: false })
    render(await MeetYourCoachPanel({}))
    expect(screen.getByRole('link', { name: /Jane Doe/ })).toHaveAttribute(
      'href',
      '/coach/meet-your-coach/jane-doe?pos=1'
    )
  })

  it('shows the coaching-dashboard card when the client has a coach', async () => {
    myCoaches.mockResolvedValue([
      { coachProfileId: 'p1', handle: 'jane-doe', displayName: 'Jane Doe' },
    ])
    render(await CoachingDashboardCard({ userId: 'u1' }))
    expect(myCoaches).toHaveBeenCalledWith('u1')
    const link = screen.getByRole('link', { name: /Login to your coaching dashboard/i })
    expect(link).toHaveAttribute('href', '/client/dashboard/my-coaches')
  })

  it('renders no card (never throws) when the myCoaches lookup fails', async () => {
    myCoaches.mockRejectedValue(new Error('db down'))
    expect(await CoachingDashboardCard({ userId: 'u1' })).toBeNull()
  })

  it('renders no card when the client has no coach', async () => {
    myCoaches.mockResolvedValue([])
    const ui = await CoachingDashboardCard({ userId: 'u1' })
    expect(ui).toBeNull()
  })
})
