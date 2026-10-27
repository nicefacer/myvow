import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { DataTable } from '@/components/ui/data-table'
import AdminStaffPage from '@/app/admin/staff/page'

/**
 * What a DataTable cell renderer receives.
 *
 * `cell` is called with THE ROW ITSELF. For a long time the component called it
 * with TanStack Table's `{ row: { original } }` wrapper while all thirty-six
 * renderers across the eight admin pages read the field straight off the
 * argument, so every one of them resolved to `undefined`. Nothing threw: the
 * columns rendered, the table looked populated, and the damage was in what the
 * cells handed onward --
 *
 *  - `<RevealMemberIdentity userId={undefined} />` on staff, volunteers,
 *    coaches and users;
 *  - "Joined" columns calling `formatDate(undefined)`;
 *  - the Ban, Suspend, Reset-password and Delete buttons on /admin/staff and
 *    /admin/volunteers posting `userId: undefined` to
 *    /api/admin/users/action.
 *
 * The first group is visible once you look. The third is not: the request goes
 * out, the route answers, and the only sign is that nothing happened to the
 * person you meant it for.
 *
 * So this file asserts the contract from both ends. The first describe pins the
 * component's side of it, including the shape that was wrong, because
 * `{ row: { original } }` is what muscle memory produces for anyone who has
 * used TanStack Table and it would merge cleanly. The second renders the real
 * /admin/staff page and reads the body of the request a destructive button
 * actually sends -- the assertion that would have caught this, since it is the
 * one failure the page's own appearance does not show.
 */

jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }))

type Row = { id: string; name: string; createdAt: string }

const ROWS: Row[] = [
  { id: 'row-1', name: 'First', createdAt: '2026-01-02T00:00:00.000Z' },
  { id: 'row-2', name: 'Second', createdAt: '2026-03-04T00:00:00.000Z' },
]

describe('DataTable cell contract', () => {
  it('hands the renderer the row object itself, not a wrapper around it', () => {
    const seen: unknown[] = []

    render(
      <DataTable
        columns={[{ header: 'Name', accessorKey: 'name', cell: (row) => { seen.push(row); return row.name } }]}
        data={ROWS}
      />
    )

    // Identity, not a structural match: a renderer that mutates or compares the
    // row is entitled to the same object the caller passed in `data`.
    expect(seen).toEqual([ROWS[0], ROWS[1]])
    expect(seen[0]).toBe(ROWS[0])
    expect(seen[1]).toBe(ROWS[1])
  })

  it('does not wrap the row in TanStack Table\'s { row: { original } } shape', () => {
    const seen: any[] = []

    render(
      <DataTable
        columns={[{ header: 'Name', cell: (row) => { seen.push(row); return row.name } }]}
        data={[ROWS[0]]}
      />
    )

    // Stated explicitly and negatively, because this is the drift being guarded
    // against: under the old shape `seen[0].row.original.id` was the id and
    // `seen[0].id` was undefined, which is exactly backwards from every call
    // site in the app.
    expect(seen[0].row).toBeUndefined()
    expect(seen[0].original).toBeUndefined()
    expect(seen[0].id).toBe('row-1')
  })

  it('reads an id off the row for a handler, which is what the action buttons do', () => {
    const clicked: string[] = []

    render(
      <DataTable
        columns={[
          {
            header: 'Actions',
            cell: (row) => (
              <button type="button" onClick={() => clicked.push(row.id)}>
                Act on {row.name}
              </button>
            ),
          },
        ]}
        data={ROWS}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Act on Second' }))

    // `['undefined']` was the old result, stringified by the push -- a value a
    // route happily accepts and finds nobody for.
    expect(clicked).toEqual(['row-2'])
  })

  it('still falls back to accessorKey for a column with no cell renderer', () => {
    render(
      <DataTable
        columns={[{ header: 'Name', accessorKey: 'name' }, { header: 'Id', accessorKey: 'id' }]}
        data={ROWS}
      />
    )

    expect(screen.getByText('First')).toBeInTheDocument()
    expect(screen.getByText('row-1')).toBeInTheDocument()
  })
})

describe('/admin/staff rows carry a real user id', () => {
  const STAFF = {
    id: 'staff-7',
    createdAt: '2026-02-03T00:00:00.000Z',
    deletedAt: null,
  }

  let posted: { url: string; body: any }[]

  beforeEach(() => {
    posted = []
    jest.spyOn(window, 'confirm').mockReturnValue(true)
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'POST') {
        posted.push({ url, body: JSON.parse(String(init.body)) })
        if (url.includes('/api/admin/identity/reveal')) {
          return { ok: true, json: async () => ({ firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' }) } as any
        }
        return { ok: true, json: async () => ({ ok: true }) } as any
      }
      return { ok: true, json: async () => ({ users: [STAFF] }) } as any
    }) as any
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('posts the staff member\'s id when Ban is pressed', async () => {
    render(<AdminStaffPage />)
    const ban = await screen.findByTitle('Ban')

    fireEvent.click(ban)

    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].url).toContain('/api/admin/users/action')
    expect(posted[0].body).toEqual({ userId: 'staff-7', action: 'BAN' })
  })

  it('names the right person when an identity is revealed', async () => {
    render(<AdminStaffPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reveal identity' }))

    // By label, not by role: the page's own "Search staff..." box is a textbox
    // too, and `getByRole('textbox')` finds both.
    fireEvent.change(screen.getByLabelText(/Why you need this person/), {
      target: { value: 'Safeguarding follow-up on an open case.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reveal and record' }))

    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].url).toContain('/api/admin/identity/reveal')
    expect(posted[0].body).toMatchObject({ userId: 'staff-7', surface: 'staff' })
  })

  it('formats the joined date from the row rather than from undefined', async () => {
    render(<AdminStaffPage />)

    // The visible half of the same bug, and the mildest: `formatDate` answers
    // 'N/A' for a falsy date rather than throwing, so every Joined column on
    // every admin list read "N/A" and looked like missing data instead of a
    // broken call.
    expect(await screen.findByText(/2026/)).toBeInTheDocument()
    expect(screen.queryByText('N/A')).not.toBeInTheDocument()
  })
})
