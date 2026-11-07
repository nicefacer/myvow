/**
 * @jest-environment node
 */
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'

/**
 * Rule 4 of the audit: every route that sends email is rate-limited. The
 * helper is what each of those routes calls; the contact form below is the
 * public one that had no limit at all.
 */
describe('emailRateLimit', () => {
  it('lets the allowance through, then answers 429 with Retry-After', async () => {
    const who = `t-${Math.random()}`
    const limit = { limit: 2, windowMs: 60_000 }
    expect(emailRateLimit('test', who, limit)).toBeNull()
    expect(emailRateLimit('test', who, limit)).toBeNull()
    const refused = emailRateLimit('test', who, limit)
    expect(refused?.status).toBe(429)
    expect(refused?.headers.get('Retry-After')).toBe('60')
  })

  // One route's traffic must never spend another's allowance.
  it('keeps buckets apart', () => {
    const who = `t-${Math.random()}`
    const limit = { limit: 1, windowMs: 60_000 }
    expect(emailRateLimit('a', who, limit)).toBeNull()
    expect(emailRateLimit('b', who, limit)).toBeNull()
    expect(emailRateLimit('a', who, limit)?.status).toBe(429)
  })

  it('keeps public forms tighter than staff decisions', () => {
    expect(EMAIL_LIMITS.publicForm.limit).toBeLessThan(EMAIL_LIMITS.staffDecision.limit)
  })
})

describe('the ChatRestore contact form', () => {
  const ORIGINAL = { ...process.env }
  beforeAll(() => {
    process.env.MYVOW_CONTACT_TO = 'team@example.invalid'
    delete process.env.SMTP_HOST // logs instead of sending, so no mail leaves the test
  })
  afterAll(() => {
    process.env = ORIGINAL
  })

  function post(ip: string, email: string) {
    return new Request('http://localhost/api/chatrestore/contact', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ name: 'N', email, message: 'hello' }),
    })
  }

  it('refuses a burst from one IP', async () => {
    const { POST } = await import('@/app/api/chatrestore/contact/route')
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    const ip = '203.0.113.77'
    const statuses: number[] = []
    for (let i = 0; i < EMAIL_LIMITS.publicForm.limit + 1; i++) {
      statuses.push((await POST(post(ip, `p${i}@example.invalid`) as never)).status)
    }
    expect(statuses.slice(0, -1).every((s) => s === 200)).toBe(true)
    expect(statuses[statuses.length - 1]).toBe(429)
    log.mockRestore()
  })

  it('refuses repeats for one address across IPs', async () => {
    const { POST } = await import('@/app/api/chatrestore/contact/route')
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    const statuses: number[] = []
    for (let i = 0; i < EMAIL_LIMITS.publicFormPerAddress.limit + 1; i++) {
      statuses.push((await POST(post(`198.51.100.${i + 10}`, 'same@example.invalid') as never)).status)
    }
    expect(statuses[statuses.length - 1]).toBe(429)
    log.mockRestore()
  })
})
