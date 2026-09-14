import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'

function headers(init: Record<string, string>): Headers {
  return new Headers(init)
}

/**
 * These two functions exist because the write they feed IS the evidence. A
 * value too long for its column does not truncate in Postgres -- it raises,
 * and the acknowledgement or signature is never recorded. The party affected
 * can then never complete it, and nothing counts the failure, because it
 * surfaces as a 500 rather than a refusal.
 */
describe('clientIpFrom', () => {
  it('takes the client, not the proxies behind it', () => {
    expect(clientIpFrom(headers({ 'x-forwarded-for': '203.0.113.7, 198.51.100.2' }))).toBe(
      '203.0.113.7'
    )
  })

  it('cuts a list of IPv6 hops to fit the column', () => {
    const hop = '2001:0db8:85a3:0000:0000:8a2e:0370:7334'
    const ip = clientIpFrom(headers({ 'x-forwarded-for': `${hop}, ${hop}` }))
    expect(ip).toBe(hop)
    expect((ip as string).length).toBeLessThanOrEqual(45)
  })

  // Splitting on the comma is what a caller reaches for first, and it is not
  // enough: one token can exceed 45 characters with no comma anywhere in it.
  it('cuts a single over-long token, which splitting alone would not', () => {
    const ip = clientIpFrom(headers({ 'x-forwarded-for': 'a'.repeat(200) }))
    expect((ip as string).length).toBe(45)
  })

  it('is null when the header is absent or empty', () => {
    expect(clientIpFrom(headers({}))).toBeNull()
    expect(clientIpFrom(headers({ 'x-forwarded-for': '' }))).toBeNull()
    expect(clientIpFrom(headers({ 'x-forwarded-for': '   ' }))).toBeNull()
    expect(clientIpFrom(headers({ 'x-forwarded-for': ' , 198.51.100.2' }))).toBeNull()
  })
})

describe('userAgentFrom', () => {
  it('keeps a normal agent intact', () => {
    expect(userAgentFrom(headers({ 'user-agent': 'Mozilla/5.0' }))).toBe('Mozilla/5.0')
  })

  it('cuts an over-long agent to fit the column', () => {
    const agent = userAgentFrom(headers({ 'user-agent': 'x'.repeat(1000) }))
    expect((agent as string).length).toBe(300)
  })

  it('is null when the header is absent or empty', () => {
    expect(userAgentFrom(headers({}))).toBeNull()
    expect(userAgentFrom(headers({ 'user-agent': '  ' }))).toBeNull()
  })
})
