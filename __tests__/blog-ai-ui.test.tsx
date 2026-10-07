import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { BlogHub } from '@/components/blog/BlogHub'
import { AiAssistPanel } from '@/components/blog/ai-editor'

type Route = { ok?: boolean; status?: number; json: unknown }

/** URL-routed fetch mock: the hub also loads its feeds on mount. */
function mockFetch(routes: Record<string, Route>) {
  const fetchMock = jest.fn(async (url: string) => {
    const hit = Object.keys(routes).find((k) => String(url).startsWith(k))
    const r: Route = hit ? routes[hit] : { json: { posts: [] } }
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.json }
  })
  global.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

function callsTo(fetchMock: jest.Mock, path: string) {
  return fetchMock.mock.calls.filter(([u]) => u === path)
}

function openWriteTab() {
  fireEvent.click(screen.getByRole('button', { name: /^Write$/ }))
}

describe('Blog AI assist panel (Slice 17 Task 3)', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('renders topic, article type, word count and Generate for a paid user, with no upgrade prompt', async () => {
    mockFetch({})
    render(<BlogHub basePath="/client/dashboard" currentPlan="STANDER" upgradeHref="/client/dashboard/upgrade" />)
    openWriteTab()

    expect(screen.getByLabelText('Topic')).toBeInTheDocument()
    const type = screen.getByLabelText('Article type') as HTMLSelectElement
    for (const t of ['Devotional', 'How-to', 'Testimony', 'Encouragement', 'Announcement']) {
      expect(screen.getByRole('option', { name: t })).toBeInTheDocument()
    }
    expect(type.value).toBe('Devotional')
    expect(screen.getByLabelText(/Target length/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Upgrade/i })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/Loading/i)).not.toBeInTheDocument())
  })

  it('Generate POSTs /api/blog/ai/write with the inputs and fills the title and content fields', async () => {
    const fetchMock = mockFetch({
      '/api/blog/ai/write': { json: { title: 'Peace in the Storm', content: 'A calm word for a hard season.' } },
    })
    render(<BlogHub basePath="/client/dashboard" currentPlan="STANDER" />)
    openWriteTab()

    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Finding peace' } })
    fireEvent.change(screen.getByLabelText('Article type'), { target: { value: 'Testimony' } })
    fireEvent.change(screen.getByLabelText(/Target length/i), { target: { value: '800' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    await waitFor(() => expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Peace in the Storm'))
    expect((screen.getByLabelText('Content') as HTMLTextAreaElement).value).toBe('A calm word for a hard season.')

    const calls = callsTo(fetchMock as unknown as jest.Mock, '/api/blog/ai/write')
    expect(calls).toHaveLength(1)
    const init = calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({
      topic: 'Finding peace',
      articleType: 'Testimony',
      wordCountTarget: 800,
    })
  })

  it('Generate image POSTs /api/blog/ai/image and appends the returned mediaId image to the content', async () => {
    const fetchMock = mockFetch({
      '/api/blog/ai/image': { json: { mediaId: 'media-123' } },
    })
    render(<BlogHub basePath="/client/dashboard" currentPlan="MIRACLE" />)
    openWriteTab()

    fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'Existing text.' } })
    fireEvent.change(screen.getByLabelText('Image prompt'), { target: { value: 'sunrise over a field' } })
    fireEvent.click(screen.getByRole('button', { name: /Generate image/i }))

    await waitFor(() =>
      expect((screen.getByLabelText('Content') as HTMLTextAreaElement).value).toContain(
        '<img src="/api/media/objects/media-123" alt="" />'
      )
    )
    const content = (screen.getByLabelText('Content') as HTMLTextAreaElement).value
    expect(content.startsWith('Existing text.')).toBe(true)

    const calls = callsTo(fetchMock as unknown as jest.Mock, '/api/blog/ai/image')
    expect(calls).toHaveLength(1)
    expect(JSON.parse((calls[0][1] as RequestInit).body as string)).toEqual({ prompt: 'sunrise over a field' })
  })

  it('shows an inline message for 503 and for 429 on write', async () => {
    const onDraft = jest.fn()
    const onInsertImage = jest.fn()
    mockFetch({ '/api/blog/ai/write': { ok: false, status: 503, json: { error: 'AI is not available' } } })
    render(<AiAssistPanel currentPlan="STANDER" onDraft={onDraft} onInsertImage={onInsertImage} />)

    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Grace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/AI is not available/i)

    mockFetch({ '/api/blog/ai/write': { ok: false, status: 429, json: { error: 'limit' } } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/daily limit/i))
    expect(onDraft).not.toHaveBeenCalled()
  })

  it('shows inline 503 and 429 messages for image generation and inserts nothing', async () => {
    const onInsertImage = jest.fn()
    mockFetch({ '/api/blog/ai/image': { ok: false, status: 503, json: { error: 'AI is not available' } } })
    render(<AiAssistPanel currentPlan="STANDER" onDraft={jest.fn()} onInsertImage={onInsertImage} />)

    fireEvent.change(screen.getByLabelText('Image prompt'), { target: { value: 'a dove' } })
    fireEvent.click(screen.getByRole('button', { name: /Generate image/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/AI is not available/i)

    mockFetch({ '/api/blog/ai/image': { ok: false, status: 429, json: { error: 'limit' } } })
    fireEvent.click(screen.getByRole('button', { name: /Generate image/i }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/daily limit/i))
    expect(onInsertImage).not.toHaveBeenCalled()
  })

  it('shows an upgrade message on a 402', async () => {
    mockFetch({ '/api/blog/ai/write': { ok: false, status: 402, json: { error: 'upgrade' } } })
    render(<AiAssistPanel currentPlan="STANDER" onDraft={jest.fn()} onInsertImage={jest.fn()} />)
    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Grace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Upgrade/i)
  })

  it('a FREE user sees the FeatureLock upgrade state, with the controls inert', async () => {
    const fetchMock = mockFetch({})
    render(<BlogHub basePath="/client/dashboard" currentPlan="FREE" upgradeHref="/client/dashboard/upgrade" />)
    openWriteTab()

    const link = await screen.findByRole('link', { name: /Upgrade/i })
    expect(link).toHaveAttribute('href', '/client/dashboard/upgrade')
    expect(screen.getByText(/Covenant Stander feature/i)).toBeInTheDocument()

    const locked = screen.getByLabelText('Topic').closest('[aria-hidden]')
    expect(locked).toHaveClass('pointer-events-none')

    // The hand-written editor stays usable and no AI call is made.
    expect(screen.getByLabelText('Title')).toBeInTheDocument()
    expect(callsTo(fetchMock as unknown as jest.Mock, '/api/blog/ai/write')).toHaveLength(0)
  })
})
