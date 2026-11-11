/**
 * @jest-environment node
 */
export {} // force module scope: sibling tests declare their own top-level
// names and this file would otherwise collide with them at the
// `tsc --noEmit` global scope.

/**
 * The two gaps a security pass over this repo found that were reachable from
 * the public internet, and the guards now in front of them.
 *
 * 1. Every rate limit was keyed on the RAW `x-forwarded-for` header, which
 *    any caller sets to anything. A different value per request meant a fresh
 *    empty bucket per request, so the limits on signup, password reset, email
 *    verification and the captcha endpoints counted to one forever.
 *
 * 2. `POST /api/blog` stored article HTML verbatim, and the reader renders it
 *    with `dangerouslySetInnerHTML`. Any signed-in member could post, and a
 *    COMMUNITY-audience post publishes with no approval step, so a member
 *    could put markup of their choosing in front of every other member.
 */
import { rateLimitIp, UNKNOWN_IP_KEY } from '@/lib/security/client-ip'
import { sanitizeArticleHtml, sanitizePlainText } from '@/lib/security/sanitize-html'

function headers(forwardedFor?: string): Headers {
  const h = new Headers()
  if (forwardedFor !== undefined) h.set('x-forwarded-for', forwardedFor)
  return h
}

describe('rateLimitIp', () => {
  const original = process.env.TRUSTED_PROXY_HOPS
  afterEach(() => {
    if (original === undefined) delete process.env.TRUSTED_PROXY_HOPS
    else process.env.TRUSTED_PROXY_HOPS = original
  })

  it('reads the address our own proxy appended, not the one the caller sent', () => {
    // One trusted hop: our edge appends the address it received the
    // connection from, so the RIGHTMOST entry is the real client. Everything
    // to its left arrived in the request and is the caller's own invention.
    expect(rateLimitIp(headers('203.0.113.9, 198.51.100.7'))).toBe('198.51.100.7')
  })

  it('gives a spoofer the SAME bucket however much it prepends', () => {
    // This is the whole point. Before the fix each of these was a distinct
    // key and the limiter counted each to one.
    const real = '198.51.100.7'
    const keys = new Set(
      [
        `1.1.1.1, ${real}`,
        `2.2.2.2, ${real}`,
        `9.9.9.9, 8.8.8.8, 7.7.7.7, ${real}`,
        `not-an-ip, ${real}`,
      ].map((value) => rateLimitIp(headers(value)))
    )
    expect(keys).toEqual(new Set([real]))
  })

  it('falls back to one shared bucket when the header is absent or junk', () => {
    expect(rateLimitIp(headers())).toBe(UNKNOWN_IP_KEY)
    expect(rateLimitIp(headers(''))).toBe(UNKNOWN_IP_KEY)
    expect(rateLimitIp(headers('not-an-ip'))).toBe(UNKNOWN_IP_KEY)
    expect(rateLimitIp(headers('   '))).toBe(UNKNOWN_IP_KEY)
  })

  it('never returns a key the caller chose', () => {
    // A forged value must not become the bucket name, which is what made the
    // old `?? 'unknown'` read exploitable.
    const forged = 'attacker-chosen-value'
    expect(rateLimitIp(headers(forged))).toBe(UNKNOWN_IP_KEY)
    expect(rateLimitIp(headers(`${forged}, ${forged}`))).toBe(UNKNOWN_IP_KEY)
  })

  it('honours TRUSTED_PROXY_HOPS for a deployment behind two proxies', () => {
    process.env.TRUSTED_PROXY_HOPS = '2'
    expect(rateLimitIp(headers('203.0.113.9, 198.51.100.7, 192.0.2.1'))).toBe('198.51.100.7')
  })

  it('collapses IPv6 to its /64 so one allocation is one bucket', () => {
    // The client is the rightmost entry, so the IPv6 address goes there.
    const a = rateLimitIp(headers('198.51.100.7, 2001:db8:1:2:aaaa:bbbb:cccc:dddd'))
    const b = rateLimitIp(headers('198.51.100.7, 2001:db8:1:2:1111:2222:3333:4444'))
    expect(a).toBe(b)
    expect(a).toContain('/64')
  })

  it('treats a header shorter than the hop count as untrustworthy', () => {
    process.env.TRUSTED_PROXY_HOPS = '3'
    expect(rateLimitIp(headers('203.0.113.9'))).toBe(UNKNOWN_IP_KEY)
  })
})

describe('sanitizeArticleHtml', () => {
  it('keeps the markup an article is actually made of', () => {
    const html =
      '<h2>A heading</h2><p>Some <strong>bold</strong> and <em>italic</em> text.</p><ul><li>one</li></ul>'
    expect(sanitizeArticleHtml(html)).toBe(html)
  })

  it('removes a script element and its source', () => {
    const out = sanitizeArticleHtml('<p>before</p><script>alert(document.cookie)</script><p>after</p>')
    expect(out).not.toContain('script')
    expect(out).not.toContain('alert')
    expect(out).toContain('before')
    expect(out).toContain('after')
  })

  it('strips every event handler attribute', () => {
    const out = sanitizeArticleHtml('<img src="/x.png" onerror="alert(1)"><p onclick="alert(2)">hi</p>')
    expect(out).not.toContain('onerror')
    expect(out).not.toContain('onclick')
    expect(out).not.toContain('alert')
  })

  it('refuses a javascript: link', () => {
    const out = sanitizeArticleHtml('<a href="javascript:alert(1)">click</a>')
    expect(out).not.toContain('javascript:')
    expect(out).toContain('click')
  })

  it('refuses a data: URI image, which can carry scriptable SVG', () => {
    const out = sanitizeArticleHtml(
      '<img src="data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+">'
    )
    expect(out).not.toContain('data:')
  })

  it('drops inline style, the one injection the CSP does not stop', () => {
    // style-src allows 'unsafe-inline' because Next needs it, so stored CSS
    // would otherwise render -- enough to overlay the page with a fake form.
    const out = sanitizeArticleHtml('<p style="position:fixed;inset:0;background:red">x</p>')
    expect(out).not.toContain('style')
  })

  it('removes iframe, object and form', () => {
    const out = sanitizeArticleHtml(
      '<iframe src="https://evil.test"></iframe><object data="x"></object><form action="https://evil.test"><input name="p"></form>'
    )
    expect(out).not.toContain('iframe')
    expect(out).not.toContain('object')
    expect(out).not.toContain('<form')
    expect(out).not.toContain('<input')
  })

  it('detaches an external link from the site', () => {
    const out = sanitizeArticleHtml('<a href="https://example.test/a">x</a>')
    expect(out).toContain('rel="noopener noreferrer nofollow ugc"')
    expect(out).toContain('target="_blank"')
  })

  it('leaves an internal link alone', () => {
    const out = sanitizeArticleHtml('<a href="/blog/other">x</a>')
    expect(out).not.toContain('target=')
  })

  it('returns an empty string for a non-string, rather than stringifying it', () => {
    expect(sanitizeArticleHtml(undefined)).toBe('')
    expect(sanitizeArticleHtml(null)).toBe('')
    expect(sanitizeArticleHtml({ toString: () => '<script>x</script>' })).toBe('')
  })

  it('reduces a body that is nothing but script to empty, so the route can refuse it', () => {
    // POST /api/blog treats an empty sanitized body as a 400 rather than
    // storing a blank article.
    expect(sanitizeArticleHtml('<script>alert(1)</script>').trim()).toBe('')
  })
})

describe('sanitizePlainText', () => {
  it('removes markup from a title', () => {
    expect(sanitizePlainText('<script>alert(1)</script>My Title')).toBe('My Title')
    expect(sanitizePlainText('<b>Bold</b> title')).toBe('Bold title')
  })

  it('returns an empty string for a non-string', () => {
    expect(sanitizePlainText(undefined)).toBe('')
    expect(sanitizePlainText(42)).toBe('')
  })
})
