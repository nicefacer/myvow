/**
 * The panel an admin hands pages out from.
 *
 * The API (src/app/api/admin/page-grants/route.ts) decides which pages a person
 * may be offered and refuses everything else, so what is asserted here is the
 * panel's side of that contract: it offers exactly what the GET returned, it
 * sends the whole intended set on save, it shows the server's own words when
 * refused, and it never turns a grant it cannot offer into a silent revocation.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AssignedPages } from '@/components/admin/AssignedPages'
import AdminStaffPage from '@/app/admin/staff/page'
import AdminAmbassadorsPage from '@/app/admin/volunteers/page'

const BRIEFINGS = { key: 'church-briefings', label: 'Church briefings', description: 'Leads from churches.' }
const CONTACT = { key: 'contact-messages', label: 'Contact messages', description: 'Inbound messages.' }

type Reply = { status?: number; body: unknown }

/** Routes fetch by method and path so a test states only the replies it cares about. */
function mockApi(routes: { get?: Reply | Reply[]; put?: Reply; users?: unknown[] }) {
  const gets = Array.isArray(routes.get) ? [...routes.get] : routes.get ? [routes.get] : []
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    let reply: Reply | undefined
    if (url.startsWith('/api/users')) reply = { body: { users: routes.users ?? [] } }
    else if (url.startsWith('/api/admin/page-grants') && method === 'GET') {
      reply = gets.length > 1 ? gets.shift() : gets[0]
    } else if (url.startsWith('/api/admin/page-grants') && method === 'PUT') reply = routes.put
    if (!reply) throw new Error(`unexpected request: ${method} ${url}`)
    const status = reply.status ?? 200
    return { ok: status < 400, status, json: async () => reply!.body } as Response
  })
  global.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

const putCalls = (f: jest.Mock) => f.mock.calls.filter(([, init]) => init?.method === 'PUT')
const putBody = (f: jest.Mock) => JSON.parse(putCalls(f)[0][1].body)

async function openEditor() {
  fireEvent.click(await screen.findByRole('button', { name: /edit pages/i }))
}

describe('AssignedPages', () => {
  it('shows the pages this person already holds', async () => {
    mockApi({ get: { body: { pages: [BRIEFINGS, CONTACT], granted: ['contact-messages'] } } })
    render(<AssignedPages userId="u1" portal="STAFF" />)

    expect(await screen.findByText('Contact messages')).toBeInTheDocument()
    // Holding one page does not make the other a chip.
    expect(screen.queryByText('Church briefings')).not.toBeInTheDocument()
    expect(screen.queryByText(/no pages assigned/i)).not.toBeInTheDocument()
  })

  it('shows "No pages assigned" when they hold none', async () => {
    mockApi({ get: { body: { pages: [BRIEFINGS], granted: [] } } })
    render(<AssignedPages userId="u1" portal="STAFF" />)
    expect(await screen.findByText('No pages assigned')).toBeInTheDocument()
  })

  it('offers only the pages the server returned for this person', async () => {
    // The server has already dropped the staff-only pages for an ambassador.
    // The panel must not put them back, and a staff-only grant that survives
    // from before is not offered as an ordinary page either.
    const fetchMock = mockApi({
      get: { body: { pages: [BRIEFINGS], granted: ['payroll'] } },
    })
    render(<AssignedPages userId="amb-1" portal="VOLUNTEER" />)
    await openEditor()

    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('userId=amb-1'))
    // Church briefings, plus the held-but-unlisted payroll row.
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(screen.getByRole('checkbox', { name: /church briefings/i })).not.toBeChecked()
    expect(screen.queryByRole('checkbox', { name: /^payroll$/i })).not.toBeInTheDocument()
  })

  it('sends the full set of keys on save, not a delta', async () => {
    const fetchMock = mockApi({
      get: { body: { pages: [BRIEFINGS, CONTACT], granted: ['contact-messages'] } },
      put: { body: { granted: ['church-briefings'], revoked: [] } },
    })
    render(<AssignedPages userId="u1" portal="STAFF" />)
    await openEditor()

    // Contact messages is already held and untouched; only briefings is ticked.
    fireEvent.click(screen.getByRole('checkbox', { name: /church briefings/i }))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))

    await waitFor(() => expect(putCalls(fetchMock)).toHaveLength(1))
    const body = putBody(fetchMock)
    expect(body.userId).toBe('u1')
    expect([...body.pageKeys].sort()).toEqual(['church-briefings', 'contact-messages'])
    // Settles the post-save reload before the test ends.
    expect(await screen.findByRole('button', { name: /edit pages/i })).toBeInTheDocument()
  })

  it('tells the admin what saving will do before they press it', async () => {
    mockApi({ get: { body: { pages: [BRIEFINGS, CONTACT], granted: ['contact-messages'] } } })
    render(<AssignedPages userId="u1" portal="STAFF" />)
    await openEditor()

    expect(screen.getByRole('button', { name: /save/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /church briefings/i }))
    fireEvent.click(screen.getByRole('checkbox', { name: /contact messages/i }))

    const summary = screen.getByTestId('grant-summary')
    expect(summary).toHaveTextContent(/give.*church briefings/i)
    expect(summary).toHaveTextContent(/remove.*contact messages/i)
  })

  it('shows the error the API returned rather than a generic one', async () => {
    const refusal =
      "This account's role is MEMBER, which cannot open /admin. Only staff and ambassador accounts can be given pages."
    const fetchMock = mockApi({
      get: { body: { pages: [BRIEFINGS], granted: [] } },
      put: { status: 400, body: { error: refusal } },
    })
    render(<AssignedPages userId="u1" portal="STAFF" />)
    await openEditor()
    fireEvent.click(screen.getByRole('checkbox', { name: /church briefings/i }))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(refusal)
    // A refusal is not a race: nothing is reloaded or resent behind the admin's back.
    expect(putCalls(fetchMock)).toHaveLength(1)
    expect(fetchMock.mock.calls.filter(([, init]) => !init?.method)).toHaveLength(1)
    // The editor stays open with their ticks so they can see what was refused.
    expect(screen.getByRole('checkbox', { name: /church briefings/i })).toBeChecked()
  })

  it('reloads and asks the admin to look again on a 409, without resubmitting', async () => {
    const fetchMock = mockApi({
      get: [
        { body: { pages: [BRIEFINGS, CONTACT], granted: [] } },
        { body: { pages: [BRIEFINGS, CONTACT], granted: ['contact-messages'] } },
      ],
      put: { status: 409, body: { error: 'changed by someone else' } },
    })
    render(<AssignedPages userId="u1" portal="STAFF" />)
    await openEditor()
    fireEvent.click(screen.getByRole('checkbox', { name: /church briefings/i }))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/someone else changed/i)
    // The reload put the other admin's grant on screen and dropped our tick:
    // the admin must re-decide against what is now true.
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /contact messages/i })).toBeChecked())
    expect(screen.getByRole('checkbox', { name: /church briefings/i })).not.toBeChecked()
    expect(putCalls(fetchMock)).toHaveLength(1)
    expect(fetchMock.mock.calls.filter(([, init]) => !init?.method)).toHaveLength(2)
  })

  describe('a grant the server did not offer a page for', () => {
    const stale = { pages: [BRIEFINGS], granted: ['payroll', 'church-briefings'] }

    it('is shown as its own row that explains itself', async () => {
      mockApi({ get: { body: stale } })
      render(<AssignedPages userId="u1" portal="STAFF" />)
      await openEditor()

      const row = screen.getByTestId('stale-grant-payroll')
      expect(within(row).getByText('payroll')).toBeInTheDocument()
      expect(row).toHaveTextContent(/no longer a page this person can be offered/i)
      expect(within(row).getByRole('checkbox')).toBeChecked()
    })

    it('is kept in the saved set unless the admin unticks it', async () => {
      const fetchMock = mockApi({ get: { body: stale }, put: { body: { granted: [], revoked: [] } } })
      render(<AssignedPages userId="u1" portal="STAFF" />)
      await openEditor()

      // Removing the ordinary page must not take the unlisted one with it.
      fireEvent.click(screen.getByRole('checkbox', { name: /church briefings/i }))
      fireEvent.click(screen.getByRole('button', { name: /save/i }))
      await waitFor(() => expect(putCalls(fetchMock)).toHaveLength(1))
      expect(putBody(fetchMock).pageKeys).toEqual(['payroll'])
      expect(await screen.findByRole('button', { name: /edit pages/i })).toBeInTheDocument()
    })

    it('is revoked when the admin unticks it, and the summary says so', async () => {
      const fetchMock = mockApi({ get: { body: stale }, put: { body: { granted: [], revoked: ['payroll'] } } })
      render(<AssignedPages userId="u1" portal="STAFF" />)
      await openEditor()

      fireEvent.click(within(screen.getByTestId('stale-grant-payroll')).getByRole('checkbox'))
      expect(screen.getByTestId('grant-summary')).toHaveTextContent(/remove.*payroll/i)
      fireEvent.click(screen.getByRole('button', { name: /save/i }))
      await waitFor(() => expect(putCalls(fetchMock)).toHaveLength(1))
      expect(putBody(fetchMock).pageKeys).toEqual(['church-briefings'])
      expect(await screen.findByRole('button', { name: /edit pages/i })).toBeInTheDocument()
    })

    it('is still shown, and still removable, when no page can be offered at all', async () => {
      // A suspended account: pages is [] but the grants are still there.
      mockApi({ get: { body: { pages: [], granted: ['payroll'] } } })
      render(<AssignedPages userId="u1" portal="STAFF" />)
      await openEditor()

      expect(screen.getByText(/no pages can be offered to this person/i)).toBeInTheDocument()
      expect(within(screen.getByTestId('stale-grant-payroll')).getByRole('checkbox')).toBeChecked()
      expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    })
  })

  it('says so, and offers no save, when there is nothing to offer and nothing held', async () => {
    mockApi({ get: { body: { pages: [], granted: [] } } })
    render(<AssignedPages userId="u1" portal="VOLUNTEER" />)
    await openEditor()

    expect(screen.getByText(/no pages can be offered to this person/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })

  it('renders no member name anywhere and asks for none', async () => {
    const fetchMock = mockApi({
      get: { body: { pages: [BRIEFINGS], granted: ['church-briefings'] } },
      put: { body: { granted: [], revoked: ['church-briefings'] } },
    })
    const { container } = render(<AssignedPages userId="u1" portal="STAFF" />)
    await openEditor()
    fireEvent.click(screen.getByRole('checkbox', { name: /church briefings/i }))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(putCalls(fetchMock)).toHaveLength(1))
    expect(await screen.findByRole('button', { name: /edit pages/i })).toBeInTheDocument()

    // Identity is found by exact email search and revealed, on purpose, by the
    // list's own control. This panel never calls the reveal endpoint, and its
    // requests carry an id and page keys only.
    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url)).not.toMatch(/identity|reveal|firstName|lastName|email/i)
      expect(String(init?.body ?? '')).not.toMatch(/firstName|lastName|email|name/i)
    }
    expect(container.textContent).not.toMatch(/@/)
  })

  it('shows a load failure instead of an empty panel', async () => {
    mockApi({ get: { status: 404, body: { error: 'That person was not found.' } } })
    render(<AssignedPages userId="gone" portal="STAFF" />)
    expect(await screen.findByText('That person was not found.')).toBeInTheDocument()
    expect(screen.queryByText('No pages assigned')).not.toBeInTheDocument()
  })
})

describe('the admin lists carry the panel', () => {
  // DataTable hands a cell { row: { original } }, not the row. A column written
  // like its neighbours (d.id) would ask the API about userId=undefined, so the
  // panel is rendered through the real lists and the id it asks about is checked.
  const users = [{ id: 'user-abc', createdAt: '2026-01-01T00:00:00Z', deletedAt: null }]

  it.each([
    ['staff', AdminStaffPage],
    ['ambassador', AdminAmbassadorsPage],
  ] as const)('the %s list has an Assigned pages column for each row', async (_name, Page) => {
    const fetchMock = mockApi({ users, get: { body: { pages: [BRIEFINGS], granted: ['church-briefings'] } } })
    await act(async () => {
      render(<Page />)
    })

    expect(await screen.findByText('Assigned pages')).toBeInTheDocument()
    expect(await screen.findByText('Church briefings')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/page-grants?userId=user-abc')
  })
})
