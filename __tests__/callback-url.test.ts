import { safeCallbackPath } from '@/lib/callback-url'

/**
 * The privacy notice is a page a member is pushed to by a gate, carrying where
 * they were going in a query parameter. That is exactly the position an
 * attacker wants: a link to a real MyVow page, on the real domain, which
 * bounces the member somewhere else the moment they press the button they were
 * told to press. The bounce is the payload, and it arrives already trusted.
 *
 * So the parameter is not a URL. It is a path on this origin, or it is the
 * fallback.
 */
const FALLBACK = '/counseling'

describe('safeCallbackPath', () => {
  it('keeps a relative path', () => {
    expect(safeCallbackPath('/counseling/consent/abc-123', FALLBACK)).toBe(
      '/counseling/consent/abc-123'
    )
  })

  it('keeps a relative path with a query and a fragment', () => {
    expect(safeCallbackPath('/counseling?tab=clinical#top', FALLBACK)).toBe(
      '/counseling?tab=clinical#top'
    )
  })

  it('keeps a bare slash', () => {
    expect(safeCallbackPath('/', FALLBACK)).toBe('/')
  })

  // A protocol-relative URL. It looks like a path because it starts with a
  // slash, and browsers read it as another origin entirely.
  it('rejects a protocol-relative URL', () => {
    expect(safeCallbackPath('//evil.com', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('//evil.com/counseling', FALLBACK)).toBe(FALLBACK)
  })

  it('rejects an absolute URL', () => {
    expect(safeCallbackPath('https://evil.com', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('http://evil.com/counseling', FALLBACK)).toBe(FALLBACK)
  })

  // A backslash is normalised to a forward slash in the authority position, so
  // every one of these is `//evil.com` by the time a browser navigates. A
  // guard that only looked for a literal '//' would pass all of them.
  it('rejects the backslash spellings of a protocol-relative URL', () => {
    expect(safeCallbackPath('/\\evil.com', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('\\\\evil.com', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('\\/evil.com', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('/\\/evil.com', FALLBACK)).toBe(FALLBACK)
  })

  it('rejects a scheme that is not http at all', () => {
    expect(safeCallbackPath('javascript:alert(1)', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('data:text/html,<script>x</script>', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('mailto:someone@evil.com', FALLBACK)).toBe(FALLBACK)
  })

  // Leading whitespace and control characters are stripped by browsers before
  // the URL is parsed, so ' //evil.com' and '/\tevil.com' are not the strings
  // they appear to be.
  it('rejects anything carrying whitespace or control characters', () => {
    expect(safeCallbackPath('  //evil.com', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('/\tevil.com', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('/\nevil.com', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('/coun seling', FALLBACK)).toBe(FALLBACK)
  })

  it('falls back when there is nothing to fall back from', () => {
    expect(safeCallbackPath(null, FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath(undefined, FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('', FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath('counseling', FALLBACK)).toBe(FALLBACK)
  })

  // A non-string arrives whenever a query parameter is repeated, and
  // `raw.startsWith` on an array would throw inside a render.
  it('falls back for a value that is not a string', () => {
    expect(safeCallbackPath(['/a', '/b'] as unknown as string, FALLBACK)).toBe(FALLBACK)
    expect(safeCallbackPath(42 as unknown as string, FALLBACK)).toBe(FALLBACK)
  })

  // The guard must not be able to hand back something that fails its own
  // check, or a caller that re-validated would disagree with it.
  it('returns a value that passes its own check', () => {
    for (const attack of ['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:x']) {
      const out = safeCallbackPath(attack, FALLBACK)
      expect(safeCallbackPath(out, '/other')).toBe(out)
    }
  })
})
