/**
 * Slice 15c-1 Task 3: EnablePushButton (jsdom). navigator.serviceWorker and
 * PushManager are faked; the real public/sw.js is not exercised here.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EnablePushButton } from '@/components/notifications/EnablePushButton'

const jsonResponse = (body: unknown, ok = true, status = 200) =>
  Promise.resolve({ ok, status, json: async () => body } as Response)

const KEY = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'

let fetchMock: jest.Mock
const origFetch = global.fetch

function installPush(opts: { existing?: boolean; permission?: NotificationPermission } = {}) {
  const subscription = {
    endpoint: 'https://push.invalid/e1',
    toJSON: () => ({ endpoint: 'https://push.invalid/e1', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: jest.fn().mockResolvedValue(true),
  }
  const pushManager = {
    getSubscription: jest.fn().mockResolvedValue(opts.existing ? subscription : null),
    subscribe: jest.fn().mockResolvedValue(subscription),
  }
  const registration = { pushManager }
  // register() resolves a not-yet-active registration with no usable
  // pushManager; only the registration from `ready` (resolved after register)
  // can subscribe.
  const installingRegistration = {
    get pushManager(): never {
      throw new Error('subscribe used the register() registration instead of ready')
    },
  }
  let resolveReady: (r: unknown) => void = () => undefined
  const ready = new Promise((resolve) => {
    resolveReady = resolve
  })
  const serviceWorker = {
    register: jest.fn().mockImplementation(async () => {
      resolveReady(registration)
      return installingRegistration
    }),
    ready,
    getRegistration: jest.fn().mockResolvedValue(opts.existing ? registration : undefined),
  }
  Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true })
  ;(window as any).PushManager = function PushManager() {}
  ;(window as any).Notification = {
    permission: opts.permission ?? 'default',
    requestPermission: jest.fn().mockResolvedValue(opts.permission ?? 'granted'),
  }
  return { serviceWorker, pushManager, subscription }
}

function removePush() {
  delete (navigator as any).serviceWorker
  delete (window as any).PushManager
}

beforeEach(() => {
  fetchMock = jest.fn()
  global.fetch = fetchMock as any
})
afterEach(() => {
  removePush()
  delete (window as any).Notification
  global.fetch = origFetch
})

describe('EnablePushButton', () => {
  it('renders a disabled not-supported state when the APIs are absent', () => {
    removePush()
    render(<EnablePushButton />)
    const btn = screen.getByRole('button', { name: /notifications not supported on this device/i })
    expect(btn).toBeDisabled()
  })

  it('registers the service worker and POSTs the subscription on click', async () => {
    const { serviceWorker, pushManager } = installPush()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/notifications/push/key') return jsonResponse({ key: KEY })
      if (url === '/api/notifications/push/subscribe' && init?.method === 'POST') return jsonResponse({ ok: true })
      return jsonResponse({}, false, 404)
    })
    render(<EnablePushButton />)
    fireEvent.click(await screen.findByRole('button', { name: /enable push notifications/i }))

    await waitFor(() => expect(screen.getByRole('button', { name: /disable push notifications/i })).toBeInTheDocument())
    expect(serviceWorker.register).toHaveBeenCalledWith('/sw.js')
    const subscribeArg = pushManager.subscribe.mock.calls[0][0]
    expect(subscribeArg.userVisibleOnly).toBe(true)
    expect(subscribeArg.applicationServerKey).toBeInstanceOf(Uint8Array)
    expect(subscribeArg.applicationServerKey.length).toBe(65)
    const post = fetchMock.mock.calls.find(([u, i]) => u === '/api/notifications/push/subscribe' && i?.method === 'POST')
    expect(JSON.parse(post![1].body)).toMatchObject({
      endpoint: 'https://push.invalid/e1',
      keys: { p256dh: 'p', auth: 'a' },
    })
  })

  it('shows a graceful message when permission is denied and does not subscribe', async () => {
    const { pushManager } = installPush({ permission: 'denied' })
    fetchMock.mockImplementation(() => jsonResponse({ key: KEY }))
    render(<EnablePushButton />)
    fireEvent.click(await screen.findByRole('button', { name: /enable push notifications/i }))
    expect(await screen.findByText(/blocked/i)).toBeInTheDocument()
    expect(pushManager.subscribe).not.toHaveBeenCalled()
  })

  it('shows an error when the server has no VAPID key', async () => {
    installPush()
    fetchMock.mockImplementation(() => jsonResponse({ key: null }))
    render(<EnablePushButton />)
    fireEvent.click(await screen.findByRole('button', { name: /enable push notifications/i }))
    expect(await screen.findByText(/not available/i)).toBeInTheDocument()
  })

  it('disables: unsubscribes and DELETEs the endpoint', async () => {
    const { subscription } = installPush({ existing: true })
    fetchMock.mockImplementation(() => jsonResponse({ ok: true }))
    render(<EnablePushButton />)
    fireEvent.click(await screen.findByRole('button', { name: /disable push notifications/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /enable push notifications/i })).toBeInTheDocument())
    expect(subscription.unsubscribe).toHaveBeenCalled()
    const del = fetchMock.mock.calls.find(([, i]) => i?.method === 'DELETE')
    expect(JSON.parse(del![1].body)).toEqual({ endpoint: 'https://push.invalid/e1' })
  })
})
