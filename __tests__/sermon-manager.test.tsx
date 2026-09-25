import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { SermonManager, type SermonRow } from '@/components/church/SermonManager'

/**
 * What the church's sermon panel claims, and what it reports.
 *
 * The panel once promised the AI would quote the pastor "directly to your
 * congregation" from an "isolated vector sub-index" under a "Tenant Isolated"
 * badge. Passages are quoted only in answers to the church's own active
 * members, only when relevant, after scripture screening; and they live in one
 * shared table that every search filters by church -- not a separate index.
 * The panel must say what is true, and must show a church which of its
 * sermons carry scripture the system could not verify.
 */

const base: Omit<SermonRow, 'id' | 'title' | 'scripture'> = {
  preacher: 'Pastor Dale',
  preachedOn: null,
  sourceType: 'TEXT',
  status: 'READY',
  takedownAt: null,
  createdAt: '2026-09-01T00:00:00.000Z',
  lastError: null,
}

const sermons: SermonRow[] = [
  {
    ...base,
    id: 's-review',
    title: 'Daily Choice',
    scripture: {
      status: 'NEEDS_REVIEW',
      totalFindings: 1,
      findings: [
        {
          kind: 'WORDING_MISMATCH',
          citation: 'Ephesians 5:25',
          excerpt: 'Husbands, rule your wives, even as Christ ruled the assembly.',
        },
      ],
    },
  },
  { ...base, id: 's-clear', title: 'Plain Words', scripture: { status: 'CLEAR', totalFindings: 0, findings: [] } },
  { ...base, id: 's-pending', title: 'Still Checking', scripture: { status: 'PENDING', totalFindings: 0, findings: [] } },
  { ...base, id: 's-none', title: 'Not Yet Indexed', status: 'PENDING', scripture: null },
]

let fetchMock: jest.Mock

beforeEach(() => {
  fetchMock = jest.fn(async (url: string) => {
    if (url.endsWith('/terms')) {
      return { ok: true, json: async () => ({ termsText: 'Terms', termsHash: 'h', termsVersion: 1 }) }
    }
    return { ok: true, json: async () => ({ sermons }) }
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

function renderPanel() {
  return render(<SermonManager churchId="c1" initialSermons={sermons} />)
}

describe('claims', () => {
  it('makes none of the claims the code does not support', () => {
    const { container } = renderPanel()
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/tenant isolated/i)
    expect(text).not.toMatch(/directly to your congregation/i)
    expect(text).not.toMatch(/isolated vector/i)
  })

  it('says what is true about who sees the teaching and how it is checked', () => {
    const { container } = renderPanel()
    const text = container.textContent ?? ''
    expect(screen.getByText(/searched for your members only/i)).toBeTruthy()
    expect(text).toMatch(/indexed for your church only/i)
    expect(text).toMatch(/checked against the World English Bible/i)
    expect(text).toMatch(/active membership in our church/i)
  })
})

describe('the scripture report', () => {
  it('flags the sermon with unverifiable scripture and explains what happens', () => {
    const { container } = renderPanel()
    expect(screen.getByRole('button', { name: /1 to review/i })).toBeTruthy()
    expect(container.textContent).toMatch(/some sermons contain scripture we could not verify/i)
    expect(container.textContent).toMatch(/upload a corrected\s+transcript/i)
  })

  it('shows the citation, the problem and the words when opened', () => {
    renderPanel()
    expect(screen.queryByText(/rule your wives/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /1 to review/i }))
    expect(screen.getByText('Ephesians 5:25')).toBeTruthy()
    expect(screen.getByText(/wording does not match the world english bible/i)).toBeTruthy()
    expect(screen.getByText(/rule your wives, even as Christ ruled the assembly/)).toBeTruthy()
  })

  it('distinguishes clear, not yet checked, and not indexed', () => {
    renderPanel()
    expect(screen.getByText(/no problems found/i)).toBeTruthy()
    expect(screen.getByText(/not checked yet/i)).toBeTruthy()
    expect(screen.getByText(/^not indexed$/i)).toBeTruthy()
  })

  it('shows no warning when nothing needs review', () => {
    const { container } = render(
      <SermonManager churchId="c1" initialSermons={sermons.filter((s) => s.id !== 's-review')} />
    )
    expect(container.textContent).not.toMatch(/could not verify/i)
  })
})

describe('takedown', () => {
  // The route rejects a body without a requester, so the button was dead.
  it('sends the requester the route requires, and no infringement claim', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true)
    renderPanel()
    fireEvent.click(screen.getAllByRole('button', { name: /takedown/i })[0])
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/church/c1/sermons/s-review/takedown',
        expect.objectContaining({ method: 'POST' })
      )
    )
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/takedown'))
    const body = JSON.parse(call[1].body)
    expect(body.requester).toEqual(expect.any(String))
    expect(body.requester.length).toBeGreaterThan(0)
    expect(body.isInfringementClaim).toBe(false)
  })
})
