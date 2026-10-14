import { buildSmsInviteHref } from '@/lib/friends/sms-invite'

describe('buildSmsInviteHref', () => {
  it('joins multiple recipients with a comma', () => {
    const href = buildSmsInviteHref(['5551234567', '5559876543'], 'hi')
    expect(href).toBe('sms:5551234567,5559876543?&body=hi')
  })

  it('URL-encodes a body with spaces, a referral URL, and an ampersand', () => {
    const body = 'Join me on MyVow & grow -- https://myvow.app/r/abc123?ref=1'
    const href = buildSmsInviteHref(['5551234567'], body)
    expect(href).toBe(`sms:5551234567?&body=${encodeURIComponent(body)}`)
    // sanity: the encoded body must not contain a raw space or raw &
    const encodedPart = href.split('?&body=')[1]
    expect(encodedPart).not.toContain(' ')
    expect(encodedPart).not.toContain('&ref')
  })

  it('returns sms:?&body=<encoded> when numbers is empty', () => {
    const href = buildSmsInviteHref([], 'Join me on MyVow')
    expect(href).toBe(`sms:?&body=${encodeURIComponent('Join me on MyVow')}`)
  })

  it('handles a single recipient with a plus-prefixed number', () => {
    const href = buildSmsInviteHref(['+15551234567'], 'Come join')
    expect(href).toBe(`sms:+15551234567?&body=${encodeURIComponent('Come join')}`)
  })

  it('produces a realistic multi-recipient invite href', () => {
    const numbers = ['+15551112222', '+15553334444', '+15555556666']
    const body = 'Join me on MyVow -- a safe, Christian community for marriage restoration. https://myvow.app/r/xyz789'
    const href = buildSmsInviteHref(numbers, body)
    expect(href).toBe(`sms:${numbers.join(',')}?&body=${encodeURIComponent(body)}`)
  })
})
