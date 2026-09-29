import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { CommunityRoomsAdminTable } from '@/components/admin/CommunityRoomsAdminTable'

const mockRoom = {
  id: 'room-1',
  name: 'Healing from Divorce',
  description: 'A safe space to process grief and loss.',
  activeStatus: true,
  position: 0,
  managerId: null,
  manager: null,
  _count: { posts: 3 },
}

describe('CommunityRoomsAdminTable', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('renders the rooms table from the admin API list', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ rooms: [mockRoom] }),
    }) as unknown as typeof fetch

    render(<CommunityRoomsAdminTable />)

    await waitFor(() => expect(screen.getByText('Healing from Divorce')).toBeInTheDocument())
    expect(screen.getByText('Unassigned')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('creates a room via POST with the entered name and description', async () => {
    const fetchMock = jest
      .fn()
      // initial GET on mount
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rooms: [] }) })
      // POST create
      .mockResolvedValueOnce({ ok: true, json: async () => ({ room: { ...mockRoom, id: 'room-2' } }) })
      // GET reload after create
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rooms: [mockRoom] }) })
    global.fetch = fetchMock as unknown as typeof fetch

    render(<CommunityRoomsAdminTable />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByLabelText('New room name'), { target: { value: 'New Room' } })
    fireEvent.change(screen.getByLabelText('New room description'), { target: { value: 'A new room' } })
    fireEvent.click(screen.getByRole('button', { name: /Create room/ }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))

    const [url, opts] = fetchMock.mock.calls[1]
    expect(url).toBe('/api/admin/community-rooms')
    expect(opts.method).toBe('POST')
    expect(JSON.parse(opts.body)).toEqual({ name: 'New Room', description: 'A new room' })
  })
})
