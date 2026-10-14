/** @jest-environment jsdom */
import { render, screen, waitFor, fireEvent } from '@testing-library/react'

import { CoachForumSettings } from '@/components/coach/forum/CoachForumSettings'
import { BrandedForumHeader } from '@/components/coach/forum/BrandedForumHeader'

type Reply = { ok?: boolean; status?: number; json: unknown }

function mockFetch(routes: Record<string, Reply>) {
  const calls: { url: string; method: string; body: any }[] = []
  ;(global as any).fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({
      url,
      method,
      body: init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    const key = Object.keys(routes).find((k) => {
      const [m, frag] = k.includes(' ') ? k.split(' ') : ['GET', k]
      return m === method && url.includes(frag)
    })
    const r = key ? routes[key] : { ok: false, status: 404, json: {} }
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.json } as Response
  })
  return calls
}

const FORUM = {
  id: 'forum1',
  name: 'Calm Hearts',
  description: null,
  guidelines: 'Be kind.',
  isActive: true,
  slogan: 'Grow together',
  logoMediaId: null,
  brandColor: '#112233',
  contactEmail: 'coach@example.com',
  contactUrl: 'https://example.com',
  membersCanPost: true,
  allowComments: true,
  showMemberCount: false,
  _count: { members: 7, posts: 3 },
}

async function renderLoaded(extra: Record<string, Reply> = {}) {
  const calls = mockFetch({
    'GET /api/coach/forum': { json: { forum: FORUM, pendingCount: 0 } },
    'PATCH /api/coach/forum': { json: { forum: FORUM } },
    ...extra,
  })
  render(<CoachForumSettings />)
  await screen.findByDisplayValue('Calm Hearts')
  return calls
}

describe('CoachForumSettings (Slice 21 Task 4)', () => {
  beforeEach(() => jest.clearAllMocks())

  it('loads GET settings and renders them', async () => {
    const calls = await renderLoaded()
    expect(calls[0].url).toContain('/api/coach/forum')
    expect(screen.getByLabelText(/forum name/i)).toHaveValue('Calm Hearts')
    expect(screen.getByLabelText(/slogan/i)).toHaveValue('Grow together')
    expect(screen.getByLabelText(/guidelines/i)).toHaveValue('Be kind.')
    expect(screen.getByLabelText(/brand color hex/i)).toHaveValue('#112233')
    expect(screen.getByLabelText(/contact email/i)).toHaveValue('coach@example.com')
    expect(screen.getByLabelText(/contact url/i)).toHaveValue('https://example.com')
    expect(screen.getByRole('switch', { name: /forum enabled/i })).toBeChecked()
    expect(screen.getByRole('switch', { name: /show member count/i })).not.toBeChecked()
  })

  it('sends a PATCH with the edited fields and toggles on Save', async () => {
    const calls = await renderLoaded()
    fireEvent.change(screen.getByLabelText(/forum name/i), { target: { value: 'New Name' } })
    fireEvent.change(screen.getByLabelText(/slogan/i), { target: { value: 'New slogan' } })
    fireEvent.change(screen.getByLabelText(/brand color hex/i), { target: { value: '#abcdef' } })
    fireEvent.change(screen.getByLabelText(/contact email/i), { target: { value: 'new@example.com' } })
    fireEvent.change(screen.getByLabelText(/contact url/i), { target: { value: 'https://new.example.com' } })
    fireEvent.click(screen.getByRole('switch', { name: /forum enabled/i }))
    fireEvent.click(screen.getByRole('switch', { name: /members can post/i }))
    fireEvent.click(screen.getByRole('switch', { name: /allow comments/i }))
    fireEvent.click(screen.getByRole('switch', { name: /show member count/i }))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    const patch = calls.find((c) => c.method === 'PATCH')!
    expect(patch.url).toContain('/api/coach/forum')
    expect(patch.body).toMatchObject({
      name: 'New Name',
      slogan: 'New slogan',
      brandColor: '#abcdef',
      contactEmail: 'new@example.com',
      contactUrl: 'https://new.example.com',
      isActive: false,
      membersCanPost: false,
      allowComments: false,
      showMemberCount: true,
    })
    expect(await screen.findByText(/settings saved/i)).toBeInTheDocument()
  })

  it('sends null (never an empty string) when a text field is cleared', async () => {
    const calls = await renderLoaded()
    fireEvent.change(screen.getByLabelText(/slogan/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/brand color hex/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/contact email/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/contact url/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/guidelines/i), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    const body = calls.find((c) => c.method === 'PATCH')!.body
    expect(body.slogan).toBeNull()
    expect(body.brandColor).toBeNull()
    expect(body.contactEmail).toBeNull()
    expect(body.contactUrl).toBeNull()
    expect(body.guidelines).toBeNull()
    expect(Object.values(body)).not.toContain('')
  })

  it('blocks an invalid brand color client-side', async () => {
    const calls = await renderLoaded()
    fireEvent.change(screen.getByLabelText(/brand color hex/i), { target: { value: 'red' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(await screen.findByText(/#rrggbb/i)).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('surfaces a server error inline', async () => {
    await renderLoaded({
      'PATCH /api/coach/forum': { ok: false, status: 400, json: { error: 'Nope.' } },
    })
    fireEvent.change(screen.getByLabelText(/forum name/i), { target: { value: 'X' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(await screen.findByText('Nope.')).toBeInTheDocument()
  })

  it('uploads a logo via presign -> PUT -> complete -> attach', async () => {
    const calls = await renderLoaded({
      'POST /api/media/uploads/m1/complete': { json: { ok: true } },
      'POST /api/media/uploads': {
        json: { mediaId: 'm1', uploadUrl: 'https://blob.test/put', headers: { 'x-ms': '1' } },
      },
      'PUT https://blob.test/put': { json: {} },
      'POST /api/coach/forum/logo': { json: { forum: { ...FORUM, logoMediaId: 'm1' } } },
    })
    const file = new File(['x'], 'logo.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText(/logo file/i), { target: { files: [file] } })
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/coach/forum/logo'))).toBe(true))
    const presign = calls.find((c) => c.url.endsWith('/api/media/uploads'))!
    expect(presign.body).toMatchObject({ purpose: 'coach-forum-logo', scopeId: 'forum1' })
    const attach = calls.find((c) => c.url.endsWith('/api/coach/forum/logo'))!
    expect(attach.body).toEqual({ mediaObjectId: 'm1' })
    expect(await screen.findByRole('button', { name: /remove logo/i })).toBeInTheDocument()
  })

  it('removes an existing logo via DELETE and clears it', async () => {
    const calls = await renderLoaded({
      'GET /api/coach/forum': { json: { forum: { ...FORUM, logoMediaId: 'm0' }, pendingCount: 0 } },
      'DELETE /api/coach/forum/logo': { json: { forum: { ...FORUM, logoMediaId: null } } },
    })
    fireEvent.click(await screen.findByRole('button', { name: /remove logo/i }))
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/api/coach/forum/logo'))
      ).toBe(true)
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /remove logo/i })).toBeNull()
    )
  })

  it('live preview reflects edited name, slogan and brand color', async () => {
    await renderLoaded()
    const preview = screen.getByTestId('forum-preview')
    expect(preview).toHaveTextContent('Calm Hearts')
    fireEvent.change(screen.getByLabelText(/forum name/i), { target: { value: 'Brand New' } })
    fireEvent.change(screen.getByLabelText(/slogan/i), { target: { value: 'Fresh slogan' } })
    fireEvent.change(screen.getByLabelText(/brand color hex/i), { target: { value: '#ff0000' } })
    expect(preview).toHaveTextContent('Brand New')
    expect(preview).toHaveTextContent('Fresh slogan')
    const header = screen.getByTestId('forum-header')
    expect(header.getAttribute('style') ?? '').toMatch(/255, 0, 0|#ff0000/i)
  })
})

describe('BrandedForumHeader', () => {
  it('renders contact links safely and the member count only when provided', () => {
    const { rerender } = render(
      <BrandedForumHeader name="F" contactEmail="a@b.co" contactUrl="https://x.example" />
    )
    expect(screen.getByRole('link', { name: /email/i })).toHaveAttribute('href', 'mailto:a@b.co')
    const web = screen.getByRole('link', { name: /website/i })
    expect(web).toHaveAttribute('rel', expect.stringContaining('noopener'))
    expect(web).toHaveAttribute('rel', expect.stringContaining('noreferrer'))
    expect(screen.queryByText(/members/i)).toBeNull()
    rerender(<BrandedForumHeader name="F" memberCount={12} />)
    expect(screen.getByText(/12 members/i)).toBeInTheDocument()
  })

  it('ignores a non-hex brand color and a non-http contact url', () => {
    render(
      <BrandedForumHeader name="F" brandColor="red;background:url(x)" contactUrl="javascript:alert(1)" />
    )
    expect(screen.getByTestId('forum-header').getAttribute('style') ?? '').not.toMatch(/url\(/)
    expect(screen.queryByRole('link', { name: /website/i })).toBeNull()
  })
})
