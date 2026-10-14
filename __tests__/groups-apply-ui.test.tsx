import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { GroupsHub } from '@/components/groups/GroupsHub'

function mockFetchSequence(responses: Array<{ ok?: boolean; json: unknown }>) {
  const fetchMock = jest.fn()
  for (const r of responses) {
    fetchMock.mockResolvedValueOnce({ ok: r.ok ?? true, json: async () => r.json })
  }
  global.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

const mockMyApplication = {
  id: 'app-1',
  groupName: 'Faithful Hearts',
  status: 'PENDING' as const,
  reviewNote: null,
  createdAt: new Date().toISOString(),
}

describe('GroupsHub -- apply to lead a group (Slice 15a Task 4)', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('a STANDER+ caller sees the apply form with the state dropdown and activities, not an upgrade prompt', async () => {
    mockFetchSequence([
      { json: { groups: [] } }, // GET /api/groups (my groups, on mount)
      { json: { applications: [] } }, // GET /api/groups/applications (inside FeatureLock, on mount)
    ])

    render(<GroupsHub currentPlan="STANDER" upgradeHref="/client/dashboard/upgrade" />)

    fireEvent.click(screen.getByRole('button', { name: /Apply to lead a group/i }))

    await waitFor(() => expect(screen.getByLabelText('State')).toBeInTheDocument())
    expect(screen.getByText('Texas')).toBeInTheDocument()
    expect(screen.getByText('Bible study')).toBeInTheDocument()
    expect(screen.getByText('Show of love')).toBeInTheDocument()
    expect(screen.getByLabelText(/attest that this group has at least/i)).toBeInTheDocument()
    expect(screen.queryByText(/Upgrade/i)).not.toBeInTheDocument()
  })

  it('a FREE caller sees the upgrade prompt (FeatureLock), same pattern as other paid features', async () => {
    mockFetchSequence([{ json: { groups: [] } }, { json: { applications: [] } }])

    render(<GroupsHub currentPlan="FREE" upgradeHref="/client/dashboard/upgrade" />)

    fireEvent.click(screen.getByRole('button', { name: /Apply to lead a group/i }))

    const upgradeLink = await screen.findByRole('link', { name: /Upgrade/i })
    expect(upgradeLink).toHaveAttribute('href', '/client/dashboard/upgrade')
    expect(screen.getByText(/Covenant Stander feature/i)).toBeInTheDocument()

    // FeatureLock blurs/disables the underlying form rather than unmounting
    // it (the same pattern PrayerCirclesHub uses) -- confirm it is inert.
    const lockedRegion = screen.getByLabelText('State').closest('[aria-hidden]')
    expect(lockedRegion).toHaveClass('pointer-events-none')
  })

  it('submitting the form POSTs the expected shape to /api/groups/applications', async () => {
    const fetchMock = mockFetchSequence([
      { json: { groups: [] } },
      { json: { applications: [] } }, // initial GET my applications
      { json: { application: { ...mockMyApplication, status: 'PENDING' } } }, // POST
      { json: { applications: [mockMyApplication] } }, // GET reload after submit
    ])

    render(<GroupsHub currentPlan="STANDER" upgradeHref="/client/dashboard/upgrade" />)
    fireEvent.click(screen.getByRole('button', { name: /Apply to lead a group/i }))
    await waitFor(() => expect(screen.getByLabelText('State')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Faithful Hearts' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'A weekly online Bible study.' } })
    fireEvent.change(screen.getByLabelText('ZIP code'), { target: { value: '90210' } })
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'CA' } })
    fireEvent.change(screen.getByLabelText('Meeting schedule'), { target: { value: 'Tuesdays 7pm' } })
    fireEvent.change(screen.getByLabelText('Contact info'), { target: { value: 'text 555-0100' } })
    fireEvent.click(screen.getByText('Bible study'))
    fireEvent.change(screen.getByLabelText('Attested member count'), { target: { value: '6' } })
    fireEvent.click(screen.getByLabelText(/attest that this group has at least/i))

    fireEvent.click(screen.getByRole('button', { name: /Submit application/i }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))

    const [url, opts] = fetchMock.mock.calls[2]
    expect(url).toBe('/api/groups/applications')
    expect(opts.method).toBe('POST')
    const body = JSON.parse(opts.body)
    expect(body).toMatchObject({
      groupName: 'Faithful Hearts',
      description: 'A weekly online Bible study.',
      mode: 'ONLINE',
      addressLine: '',
      zip: '90210',
      state: 'CA',
      meetingSchedule: 'Tuesdays 7pm',
      contactInfo: 'text 555-0100',
      attestedMemberCount: 6,
      attestationAccepted: true,
      programActivities: ['BIBLE_STUDY'],
    })

    await waitFor(() => expect(screen.getByText('Faithful Hearts')).toBeInTheDocument())
    expect(screen.getByText('PENDING')).toBeInTheDocument()
  })

  it('renders a PENDING application from the GET my-applications list', async () => {
    mockFetchSequence([
      { json: { groups: [] } },
      { json: { applications: [mockMyApplication] } },
    ])

    render(<GroupsHub currentPlan="STANDER" upgradeHref="/client/dashboard/upgrade" />)
    fireEvent.click(screen.getByRole('button', { name: /Apply to lead a group/i }))

    await waitFor(() => expect(screen.getByText('Faithful Hearts')).toBeInTheDocument())
    expect(screen.getByText('PENDING')).toBeInTheDocument()
  })
})
