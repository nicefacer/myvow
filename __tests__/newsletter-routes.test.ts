/**
 * @jest-environment node
 */
jest.mock('@/lib/newsletter', () => ({
  normaliseEmail: (e: string) => e.trim().toLowerCase(),
  requestNewsletterSubscription: jest.fn(async () => 'sent'),
  confirmNewsletterSubscription: jest.fn(async () => 'confirmed'),
}))

import { confirmNewsletterSubscription, requestNewsletterSubscription } from '@/lib/newsletter'
import { POST as subscribe } from '@/app/api/newsletter/subscribe/route'
import { POST as confirm } from '@/app/api/newsletter/confirm/route'

/**
 * The public newsletter endpoints: the footer form and the confirm button.
 */
let n = 0
function post(url: string, body: unknown, ip = `192.0.2.${(n++ % 200) + 1}`) {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  })
}
const SUB = 'http://localhost/api/newsletter/subscribe'
const CONF = 'http://localhost/api/newsletter/confirm'

beforeEach(() => jest.clearAllMocks())

describe('POST /api/newsletter/subscribe', () => {
  it('sends the confirmation for a valid address', async () => {
    const res = await subscribe(post(SUB, { email: 'Mary@Example.Invalid' }))
    expect(res.status).toBe(200)
    expect(requestNewsletterSubscription).toHaveBeenCalledWith('mary@example.invalid')
  })

  it('rejects an invalid address', async () => {
    expect((await subscribe(post(SUB, { email: 'not-an-email' }))).status).toBe(400)
  })

  // A bot filled the hidden field: same answer as a person, nothing sent.
  it('answers a honeypot submission like any other and sends nothing', async () => {
    const res = await subscribe(post(SUB, { email: 'bot@example.invalid', website: 'http://spam' }))
    expect(res.status).toBe(200)
    expect(requestNewsletterSubscription).not.toHaveBeenCalled()
  })

  it('says so when subscriptions are not configured yet', async () => {
    ;(requestNewsletterSubscription as jest.Mock).mockResolvedValueOnce('unavailable')
    expect((await subscribe(post(SUB, { email: 'u@example.invalid' }))).status).toBe(503)
  })

  it('limits repeats for one address', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 4; i++) statuses.push((await subscribe(post(SUB, { email: 'same@example.invalid' }))).status)
    expect(statuses.slice(0, 3)).toEqual([200, 200, 200])
    expect(statuses[3]).toBe(429)
  })
})

describe('POST /api/newsletter/confirm', () => {
  const TOKEN = 'b'.repeat(64)

  it('confirms a well-formed token', async () => {
    const res = await confirm(post(CONF, { token: TOKEN }))
    expect(res.status).toBe(200)
    expect(confirmNewsletterSubscription).toHaveBeenCalledWith(TOKEN)
  })

  it('rejects a malformed token before any lookup', async () => {
    expect((await confirm(post(CONF, { token: 'nope' }))).status).toBe(400)
    expect(confirmNewsletterSubscription).not.toHaveBeenCalled()
  })

  it('answers 410 for an expired or used link', async () => {
    ;(confirmNewsletterSubscription as jest.Mock).mockResolvedValueOnce('invalid')
    expect((await confirm(post(CONF, { token: TOKEN }))).status).toBe(410)
  })
})
