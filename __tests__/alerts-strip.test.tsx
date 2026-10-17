import { render, screen } from '@testing-library/react'
import { AlertsStrip } from '@/components/notifications/AlertsStrip'

describe('AlertsStrip (Slice 25b)', () => {
  it('renders nothing on a quiet day', () => {
    const { container } = render(<AlertsStrip alerts={{ rows: [], total: 0 }} centerHref="/c" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('lists alerts with the total and falls back to the centre for unsafe links', () => {
    render(
      <AlertsStrip
        centerHref="/coach/provider-dashboard/notifications"
        alerts={{
          total: 7,
          rows: [
            { id: 'a', title: 'New booking request', message: 'Confirm it', link: '/coach/provider-dashboard/schedule', category: 'bookings', createdAt: new Date().toISOString() },
            { id: 'b', title: 'Odd link', message: 'x', link: 'https://evil.example', category: 'admin', createdAt: new Date().toISOString() },
          ],
        }}
      />
    )
    expect(screen.getByRole('region', { name: 'Needs your attention' })).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('New booking request').closest('a')).toHaveAttribute('href', '/coach/provider-dashboard/schedule')
    expect(screen.getByText('Odd link').closest('a')).toHaveAttribute('href', '/coach/provider-dashboard/notifications')
  })
})
