/** @jest-environment jsdom */
import { render, screen, waitFor } from '@testing-library/react'
import { TestimonialsWall } from '@/components/testimonials/TestimonialsWall'

function mockWall(testimonials: unknown[]) {
  ;(global as any).fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ testimonials }),
  }))
}

const base = {
  authorDisplayName: 'Pat Member',
  title: null,
  imageUrl: null,
  approvedAt: null,
}

describe('TestimonialsWall video', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('renders a <video> for a testimonial with videoMediaId', async () => {
    mockWall([{ ...base, id: 't1', body: 'God restored our marriage.', videoMediaId: 'vid123' }])
    const { container } = render(<TestimonialsWall />)
    await waitFor(() => expect(screen.getByText('God restored our marriage.')).toBeTruthy())
    const video = container.querySelector('video')
    expect(video).not.toBeNull()
    expect(video!.getAttribute('src')).toBe('/api/media/objects/vid123')
    expect(video!.hasAttribute('controls')).toBe(true)
    expect(video!.getAttribute('preload')).toBe('metadata')
  })

  it('renders text and no <video> for a testimonial without videoMediaId', async () => {
    mockWall([{ ...base, id: 't2', body: 'Text only testimony here.', videoMediaId: null }])
    const { container } = render(<TestimonialsWall />)
    await waitFor(() => expect(screen.getByText('Text only testimony here.')).toBeTruthy())
    expect(container.querySelector('video')).toBeNull()
  })
})
