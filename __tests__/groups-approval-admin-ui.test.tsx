import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { GroupApplicationsAdminTable } from '@/components/admin/GroupApplicationsAdminTable'

const mockApplication = {
  id: 'app-1',
  groupName: 'Faithful Hearts',
  description: 'A weekly online Bible study for covenant marriages.',
  state: 'CA',
  zip: '90210',
  mode: 'ONLINE' as const,
  meetingSchedule: 'Tuesdays 7pm',
  attestedMemberCount: 6,
  programActivities: ['BIBLE_STUDY', 'PRAYER'],
  status: 'PENDING' as const,
  reviewNote: null,
  createdAt: new Date().toISOString(),
  applicant: { id: 'user-1', firstName: 'Jane', lastName: 'Doe', email: 'jane@test.invalid' },
}

describe('GroupApplicationsAdminTable', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('renders the applications table from the admin API list', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ applications: [mockApplication] }),
    }) as unknown as typeof fetch

    render(<GroupApplicationsAdminTable />)

    await waitFor(() => expect(screen.getByText('Faithful Hearts')).toBeInTheDocument())
    expect(screen.getByText('Jane Doe')).toBeInTheDocument()
    expect(screen.getByText('PENDING')).toBeInTheDocument()
  })

  it('clicking Approve fires PATCH with { action: "approve" }', async () => {
    const fetchMock = jest
      .fn()
      // initial GET on mount
      .mockResolvedValueOnce({ ok: true, json: async () => ({ applications: [mockApplication] }) })
      // PATCH approve
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ application: { ...mockApplication, status: 'APPROVED' }, group: { id: 'group-1' }, applied: true }),
      })
      // GET reload after approve
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ applications: [{ ...mockApplication, status: 'APPROVED' }] }),
      })
    global.fetch = fetchMock as unknown as typeof fetch

    render(<GroupApplicationsAdminTable />)
    await waitFor(() => expect(screen.getByText('Faithful Hearts')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /Approve/ }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))

    const [url, opts] = fetchMock.mock.calls[1]
    expect(url).toBe('/api/admin/group-applications/app-1')
    expect(opts.method).toBe('PATCH')
    expect(JSON.parse(opts.body)).toEqual({ action: 'approve' })
  })

  it('rejecting prompts for a note and fires PATCH with { action: "reject", note }', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ applications: [mockApplication] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ application: { ...mockApplication, status: 'REJECTED' }, applied: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ applications: [{ ...mockApplication, status: 'REJECTED' }] }),
      })
    global.fetch = fetchMock as unknown as typeof fetch

    render(<GroupApplicationsAdminTable />)
    await waitFor(() => expect(screen.getByText('Faithful Hearts')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /Reject/ }))
    fireEvent.change(screen.getByLabelText('Rejection note for Faithful Hearts'), {
      target: { value: 'Not enough confirmed attendees' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Confirm reject/ }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))

    const [url, opts] = fetchMock.mock.calls[1]
    expect(url).toBe('/api/admin/group-applications/app-1')
    expect(opts.method).toBe('PATCH')
    expect(JSON.parse(opts.body)).toEqual({ action: 'reject', note: 'Not enough confirmed attendees' })
  })
})
