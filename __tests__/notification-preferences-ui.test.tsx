import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { NotificationPreferences } from '@/components/notifications/NotificationPreferences'
import { CATEGORIES, DEFAULT_PREFS } from '@/lib/notifications/categories'

jest.mock('@/components/notifications/EnablePushButton', () => ({
  EnablePushButton: () => <button type="button">Enable push on this device</button>,
}))

describe('NotificationPreferences', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('renders the matrix from the GET, with in-app always on and the device opt-in', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ...DEFAULT_PREFS, chat: { email: true, push: true } }),
    }) as unknown as typeof fetch

    render(<NotificationPreferences />)

    await waitFor(() => expect(screen.getByText('Chat messages')).toBeInTheDocument())
    expect(screen.getByText('Groups')).toBeInTheDocument()
    // Was "Community / Forum" until Slice 23 gave the coach's own forum its
    // own category. Two rows called Forum-something, one of which is the
    // general community, is worse than naming each for what it is.
    expect(screen.getByText('Community')).toBeInTheDocument()
    expect(screen.getByText('My Forum')).toBeInTheDocument()
    expect(screen.getByText('Bookings')).toBeInTheDocument()
    expect(screen.getByText('Billing')).toBeInTheDocument()
    expect(screen.getByText('Announcements')).toBeInTheDocument()
    expect(screen.getByText('Enable push on this device')).toBeInTheDocument()

    // One row per category, each with a static (non-toggle) in-app indicator.
    expect(screen.getAllByText('In-app: always')).toHaveLength(CATEGORIES.length)
    const chatRow = screen.getByText('Chat messages').closest('tr') as HTMLElement
    const boxes = within(chatRow).getAllByRole('checkbox')
    expect(boxes).toHaveLength(2) // email + push only; in-app is not a toggle
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([true, true])

    const billingRow = screen.getByText('Billing').closest('tr') as HTMLElement
    const [billingEmail, billingPush] = within(billingRow).getAllByRole('checkbox') as HTMLInputElement[]
    expect(billingEmail.checked).toBe(true)
    expect(billingPush.checked).toBe(false)
  })

  it('toggling Email PUTs the change', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => DEFAULT_PREFS })
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
    global.fetch = fetchMock as unknown as typeof fetch

    render(<NotificationPreferences />)
    await waitFor(() => expect(screen.getByText('Chat messages')).toBeInTheDocument())

    fireEvent.click(screen.getByLabelText('Chat messages email notifications'))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe('/api/notifications/preferences')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({ category: 'chat', email: true })
    expect((screen.getByLabelText('Chat messages email notifications') as HTMLInputElement).checked).toBe(true)
  })

  it('rolls the toggle back and shows an error when the save fails', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => DEFAULT_PREFS })
      .mockResolvedValueOnce({ ok: false, json: async () => ({}) })
    global.fetch = fetchMock as unknown as typeof fetch

    render(<NotificationPreferences />)
    await waitFor(() => expect(screen.getByText('Billing')).toBeInTheDocument())

    fireEvent.click(screen.getByLabelText('Billing push notifications'))

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect((screen.getByLabelText('Billing push notifications') as HTMLInputElement).checked).toBe(false)
  })
})
