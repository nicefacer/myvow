/**
 * @jest-environment node
 *
 * Exercises the real public/sw.js in a Node vm with a fake ServiceWorker
 * global: the same-origin gate on notificationclick and the push handler.
 */
import fs from 'fs'
import path from 'path'
import vm from 'vm'

const ORIGIN = 'https://app.test'
const SW_SOURCE = fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8')

function loadSw() {
  const listeners: Record<string, (event: any) => void> = {}
  const openWindow = jest.fn().mockResolvedValue(undefined)
  const showNotification = jest.fn().mockResolvedValue(undefined)
  const self: any = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: any) => void) => {
      listeners[type] = fn
    },
    skipWaiting: jest.fn(),
    clients: { matchAll: jest.fn().mockResolvedValue([]), openWindow, claim: jest.fn() },
    registration: { showNotification },
  }
  // URL must come from the outer realm-compatible global; vm contexts have their own builtins.
  vm.runInNewContext(SW_SOURCE, { self, URL }, { filename: 'sw.js' })
  return { listeners, openWindow, showNotification }
}

async function click(data: unknown) {
  const { listeners, openWindow } = loadSw()
  const waits: Promise<unknown>[] = []
  const close = jest.fn()
  listeners.notificationclick({
    notification: { close, data },
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  })
  await Promise.all(waits)
  expect(close).toHaveBeenCalled()
  return openWindow
}

describe('public/sw.js notificationclick same-origin gate', () => {
  const root = `${ORIGIN}/`

  it.each([
    ['absolute foreign URL', { url: 'https://evil.example/x' }],
    ['protocol-relative URL', { url: '//evil.example' }],
    ['backslash host trick', { url: '/\\evil.example' }],
    ['javascript: URL', { url: 'javascript:alert(1)' }],
    ['garbage string', { url: 'http://[not a url' }],
    ['non-string url', { url: { href: 'https://evil.example' } }],
    ['numeric url', { url: 42 }],
    ['missing data', undefined],
  ])('falls back to the site root for %s', async (_label, data) => {
    const openWindow = await click(data)
    expect(openWindow).toHaveBeenCalledTimes(1)
    expect(openWindow).toHaveBeenCalledWith(root)
  })

  it('preserves a same-origin path', async () => {
    const openWindow = await click({ url: '/community/x' })
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/community/x`)
  })

  it('preserves a same-origin absolute URL', async () => {
    const openWindow = await click({ url: `${ORIGIN}/prayer?id=1` })
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/prayer?id=1`)
  })
})

describe('public/sw.js push handler', () => {
  async function push(event: any) {
    const { listeners, showNotification } = loadSw()
    const waits: Promise<unknown>[] = []
    listeners.push({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) })
    await Promise.all(waits)
    return showNotification
  }

  it('shows the title/body/url from a JSON payload', async () => {
    const show = await push({
      data: { json: () => ({ title: 'New reply', message: 'Someone replied', url: '/community/x' }) },
    })
    expect(show).toHaveBeenCalledWith('New reply', { body: 'Someone replied', data: { url: '/community/x' } })
  })

  it('falls back safely on invalid JSON', async () => {
    const show = await push({
      data: {
        json: () => {
          throw new SyntaxError('bad json')
        },
      },
    })
    expect(show).toHaveBeenCalledWith('MyVow', { body: '', data: { url: '/' } })
  })

  it('falls back safely with no payload or wrong-typed fields', async () => {
    expect(await push({ data: null })).toHaveBeenCalledWith('MyVow', { body: '', data: { url: '/' } })
    const show = await push({ data: { json: () => ({ title: 5, message: {}, url: [] }) } })
    expect(show).toHaveBeenCalledWith('MyVow', { body: '', data: { url: '/' } })
  })
})
