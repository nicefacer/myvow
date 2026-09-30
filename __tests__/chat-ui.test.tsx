/**
 * Slice 15b Task 4: chat UI (jsdom). fetch is mocked; MediaRecorder /
 * getUserMedia are faked in the VoiceRecorder recording tests, and absent in
 * the unsupported-browser test.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { MemberMenu } from '@/components/chat/MemberMenu'
import { VoiceRecorder } from '@/components/chat/VoiceRecorder'

const CONV = 'conv-1'

function msg(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    senderId: 'other',
    senderName: 'Ruth',
    kind: 'TEXT',
    body: `hello ${id}`,
    attachmentMediaId: null,
    createdAt: '2026-09-29T10:00:00.000Z',
    ...over,
  }
}

function jsonResponse(body: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: async () => body } as Response)
}

let fetchMock: jest.Mock

beforeEach(() => {
  fetchMock = jest.fn()
  global.fetch = fetchMock as unknown as typeof fetch
})

afterEach(() => {
  jest.useRealTimers()
})

describe('ChatPanel', () => {
  it('renders messages from the GET', async () => {
    fetchMock.mockImplementation(() => jsonResponse({ messages: [msg('m1'), msg('m2', { body: 'second one' })] }))
    render(<ChatPanel conversationId={CONV} currentUserId="me" />)
    expect(await screen.findByText('hello m1')).toBeInTheDocument()
    expect(screen.getByText('second one')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/conversations/${CONV}/messages`)
  })

  it('sends TEXT via POST with the body', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return jsonResponse({ message: msg('m9', { senderId: 'me', body: 'hi there' }) }, true, 201)
      return jsonResponse({ messages: [] })
    })
    render(<ChatPanel conversationId={CONV} currentUserId="me" />)
    await screen.findByText(/say hello/i)

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '  hi there  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
      expect(post).toBeTruthy()
      expect(post![0]).toBe(`/api/conversations/${CONV}/messages`)
      expect(JSON.parse(post![1].body)).toEqual({ kind: 'TEXT', body: 'hi there' })
    })
    expect(await screen.findByText('hi there')).toBeInTheDocument()
  })

  it('polls with ?since=<last message id> and appends new messages; stops on unmount', async () => {
    jest.useFakeTimers()
    let call = 0
    fetchMock.mockImplementation(() => {
      call += 1
      return jsonResponse({ messages: call === 1 ? [msg('m1')] : call === 2 ? [msg('m2', { body: 'fresh' })] : [] })
    })
    const { unmount } = render(<ChatPanel conversationId={CONV} currentUserId="me" pollMs={1000} />)
    await act(async () => { await Promise.resolve() })
    expect(await screen.findByText('hello m1')).toBeInTheDocument()

    await act(async () => { jest.advanceTimersByTime(1000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toBe(`/api/conversations/${CONV}/messages?since=m1`)
    expect(await screen.findByText('fresh')).toBeInTheDocument()

    unmount()
    await act(async () => { jest.advanceTimersByTime(5000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('renders an audio element for VOICE and AUDIO messages', async () => {
    fetchMock.mockImplementation(() =>
      jsonResponse({
        messages: [
          msg('v1', { kind: 'VOICE', body: '', attachmentMediaId: 'media-v' }),
          msg('a1', { kind: 'AUDIO', body: '', attachmentMediaId: 'media-a', createdAt: '2026-09-29T10:00:05.000Z' }),
        ],
      })
    )
    const { container } = render(<ChatPanel conversationId={CONV} currentUserId="me" />)
    await waitFor(() => expect(container.querySelectorAll('audio')).toHaveLength(2))
    const srcs = Array.from(container.querySelectorAll('audio')).map((a) => a.getAttribute('src'))
    expect(srcs).toEqual(['/api/media/objects/media-v', '/api/media/objects/media-a'])
  })
})

describe('VoiceRecorder', () => {
  it('shows a disabled, unsupported control when MediaRecorder/getUserMedia are absent', async () => {
    render(<VoiceRecorder conversationId={CONV} onRecorded={jest.fn()} />)
    const btn = await screen.findByRole('button', { name: /not supported/i })
    expect(btn).toBeDisabled()
  })

  describe('with a fake MediaRecorder', () => {
    let trackStop: jest.Mock
    let getUserMedia: jest.Mock
    const g = globalThis as unknown as { MediaRecorder?: unknown }
    const nav = navigator as unknown as { mediaDevices?: unknown }
    let prevRecorder: unknown
    let prevDevices: unknown

    class FakeRecorder {
      static isTypeSupported = () => true
      state: 'inactive' | 'recording' = 'inactive'
      mimeType = 'audio/webm'
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      constructor(public stream: unknown) {}
      start() { this.state = 'recording' }
      stop() {
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob(['abc'], { type: 'audio/webm' }) })
        this.onstop?.()
      }
    }

    beforeEach(() => {
      prevRecorder = g.MediaRecorder
      prevDevices = nav.mediaDevices
      trackStop = jest.fn()
      getUserMedia = jest.fn().mockResolvedValue({ getTracks: () => [{ stop: trackStop }] })
      g.MediaRecorder = FakeRecorder
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true, writable: true })
    })

    afterEach(() => {
      g.MediaRecorder = prevRecorder
      Object.defineProperty(navigator, 'mediaDevices', { value: prevDevices, configurable: true, writable: true })
    })

    async function startRecording(onRecorded: jest.Mock) {
      const view = render(<VoiceRecorder conversationId={CONV} onRecorded={onRecorded} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Record a voice message' }))
      await screen.findByRole('button', { name: /stop recording/i })
      return view
    }

    it('unmounting while recording discards the clip: no upload, no send, mic released', async () => {
      const onRecorded = jest.fn()
      const { unmount } = await startRecording(onRecorded)
      unmount()
      await act(async () => { await Promise.resolve() })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(onRecorded).not.toHaveBeenCalled()
      expect(trackStop).toHaveBeenCalled()
    })

    it('tapping Stop uploads (presign -> PUT -> complete) and hands the mediaId to onRecorded', async () => {
      fetchMock.mockImplementation((url: string) => {
        if (url === '/api/media/uploads') return jsonResponse({ mediaId: 'media-7', uploadUrl: 'https://blob.test/put', headers: {} })
        if (url === 'https://blob.test/put') return jsonResponse({})
        return jsonResponse({ ok: true })
      })
      const onRecorded = jest.fn()
      await startRecording(onRecorded)
      fireEvent.click(screen.getByRole('button', { name: /stop recording/i }))
      await waitFor(() => expect(onRecorded).toHaveBeenCalledWith('media-7'))
      expect(fetchMock.mock.calls.map(([u]) => u)).toEqual([
        '/api/media/uploads',
        'https://blob.test/put',
        '/api/media/uploads/media-7/complete',
      ])
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ purpose: 'chat-audio', scopeId: CONV })
      expect(trackStop).toHaveBeenCalled()
    })

    it('releases the mic and shows a non-permission error when MediaRecorder throws after getUserMedia', async () => {
      g.MediaRecorder = class {
        static isTypeSupported = () => true
        constructor() { throw new Error('unsupported config') }
      }
      render(<VoiceRecorder conversationId={CONV} onRecorded={jest.fn()} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Record a voice message' }))
      const alert = await screen.findByRole('alert')
      expect(alert).not.toHaveTextContent(/denied/i)
      expect(trackStop).toHaveBeenCalled()
    })
  })
})

describe('ChatPanel conversation switching', () => {
  it('ignores a late GET from the old conversation after the id changes', async () => {
    let resolveOld!: (r: Response) => void
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/conv-old/')) return new Promise<Response>((res) => { resolveOld = res })
      return jsonResponse({ messages: [msg('n1', { body: 'new convo message' })] })
    })
    const { rerender } = render(<ChatPanel conversationId="conv-old" currentUserId="me" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    rerender(<ChatPanel conversationId="conv-new" currentUserId="me" />)
    expect(await screen.findByText('new convo message')).toBeInTheDocument()

    // The old conversation's request finally resolves.
    await act(async () => {
      resolveOld({ ok: true, status: 200, json: async () => ({ messages: [msg('o1', { body: 'OLD leaked message' })] }) } as Response)
      await Promise.resolve()
    })
    expect(screen.queryByText('OLD leaked message')).not.toBeInTheDocument()
    expect(screen.getByText('new convo message')).toBeInTheDocument()
  })

  it('resets messages and the poll cursor when the conversation id changes', async () => {
    fetchMock.mockImplementation((url: string) =>
      jsonResponse({ messages: url.includes('/conv-a/') ? [msg('a1', { body: 'from A' })] : [msg('b1', { body: 'from B' })] })
    )
    const { rerender } = render(<ChatPanel conversationId="conv-a" currentUserId="me" />)
    expect(await screen.findByText('from A')).toBeInTheDocument()
    rerender(<ChatPanel conversationId="conv-b" currentUserId="me" />)
    expect(await screen.findByText('from B')).toBeInTheDocument()
    expect(screen.queryByText('from A')).not.toBeInTheDocument()
    // First request for the new conversation carries no cursor from the old one.
    const bCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/conv-b/'))
    expect(bCalls[0][0]).toBe('/api/conversations/conv-b/messages')
  })
})

describe('MemberMenu', () => {
  const member = { userId: 'u2', name: 'Ruth', role: 'MEMBER' as const, isMe: false }

  it('shows Message and Block, and Remove only for the owner', () => {
    const { unmount } = render(<MemberMenu groupId="g1" member={member} canRemove={false} onMessage={jest.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /actions for ruth/i }))
    expect(screen.getByRole('menuitem', { name: 'Message' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Block' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).not.toBeInTheDocument()
    unmount()

    render(<MemberMenu groupId="g1" member={member} canRemove onMessage={jest.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /actions for ruth/i }))
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeInTheDocument()
  })

  it('Block calls the block API', async () => {
    fetchMock.mockImplementation(() => jsonResponse({ ok: true }))
    const onBlocked = jest.fn()
    render(<MemberMenu groupId="g1" member={member} canRemove={false} onMessage={jest.fn()} onBlocked={onBlocked} />)
    fireEvent.click(screen.getByRole('button', { name: /actions for ruth/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Block' }))
    await waitFor(() => expect(onBlocked).toHaveBeenCalledWith(member))
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/social/block',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ userId: 'u2' }) })
    )
  })

  it('Message opens a direct conversation; Remove calls the owner-remove route', async () => {
    fetchMock.mockImplementation((url: string) =>
      url === '/api/conversations/direct' ? jsonResponse({ conversationId: 'dm-1' }) : jsonResponse({ removed: true })
    )
    const onMessage = jest.fn()
    const onRemoved = jest.fn()
    render(<MemberMenu groupId="g1" member={member} canRemove onMessage={onMessage} onRemoved={onRemoved} />)

    fireEvent.click(screen.getByRole('button', { name: /actions for ruth/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Message' }))
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith('dm-1', member))

    fireEvent.click(screen.getByRole('button', { name: /actions for ruth/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }))
    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(member))
    expect(fetchMock).toHaveBeenCalledWith('/api/groups/g1/members/u2', { method: 'DELETE' })
  })

  it('renders nothing for the viewer themself', () => {
    const { container } = render(<MemberMenu groupId="g1" member={{ ...member, isMe: true }} canRemove onMessage={jest.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})
