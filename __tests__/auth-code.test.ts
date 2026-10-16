import { createHmac } from 'crypto'
import {
  CODE_LENGTH,
  CODE_TTL_MS,
  MAX_ATTEMPTS,
  RESEND_AFTER_MS,
  generateCode,
  normaliseCode,
  hashCode,
  codeMatches,
  redactCode,
} from '@/lib/auth-code'

// process.env is shared by every suite that runs in this worker, so the pepper
// and mode variables are captured before each test and restored after it.
const mutableEnv = process.env as Record<string, string | undefined>
const GUARDED_KEYS = ['AUTH_CODE_PEPPER', 'NEXTAUTH_SECRET', 'NODE_ENV'] as const
let savedEnv: Record<string, string | undefined> = {}

beforeEach(() => {
  savedEnv = Object.fromEntries(GUARDED_KEYS.map((key) => [key, mutableEnv[key]]))
})

afterEach(() => {
  for (const key of GUARDED_KEYS) {
    if (savedEnv[key] === undefined) delete mutableEnv[key]
    else mutableEnv[key] = savedEnv[key]
  }
})

describe('generateCode', () => {
  it('returns six ASCII digits', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateCode()).toMatch(/^[0-9]{6}$/)
    }
  })

  // Both extreme leading digits must appear over 5000 draws. A generator that
  // never produced a code starting with 0 or with 9 would fail. This checks the
  // range edges only, not uniformity. A miss under a uniform generator has
  // probability (9/10)^5000, far below any flake threshold.
  it('draws both the lowest and the highest leading digit', () => {
    const leading = new Set<string>()
    for (let i = 0; i < 5000; i++) leading.add(generateCode()[0])
    expect(leading.has('0')).toBe(true)
    expect(leading.has('9')).toBe(true)
  })

  it('does not repeat itself in a short run', () => {
    const codes = new Set(Array.from({ length: 500 }, generateCode))
    expect(codes.size).toBeGreaterThan(400)
  })
})

// Members paste the code out of an email, formatting and all.
describe('normaliseCode', () => {
  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    ['123-456', '123456'],
    ['  123456  ', '123456'],
    ['12 34 56', '123456'],
  ])('reads %p as %p', (raw, expected) => {
    expect(normaliseCode(raw)).toBe(expected)
  })

  it('drops letters rather than trusting them', () => {
    expect(normaliseCode('1a2b3c4d5e6f')).toBe('123456')
  })

  it('truncates past the code length, so a long paste cannot smuggle a second code', () => {
    expect(normaliseCode('123456789')).toBe('123456')
  })

  it('returns empty for input with no digits at all', () => {
    expect(normaliseCode('not a code')).toBe('')
  })

  // A JSON body such as {"code": 123456} delivers a number. That must refuse,
  // not throw, to match codeMatches' promise that a bad input never raises.
  it('returns empty for a non-string instead of throwing', () => {
    expect(normaliseCode(123456 as unknown as string)).toBe('')
    expect(normaliseCode(null as unknown as string)).toBe('')
    expect(codeMatches(123456 as unknown as string, hashCode('123456'))).toBe(false)
  })
})

describe('hashCode', () => {
  it('is deterministic', () => {
    expect(hashCode('123456')).toBe(hashCode('123456'))
  })

  it('differs between codes', () => {
    expect(hashCode('123456')).not.toBe(hashCode('123457'))
  })

  it('never contains the plaintext', () => {
    expect(hashCode('123456')).not.toContain('123456')
  })

  it('is a hex digest, so it is safe in a text column', () => {
    expect(hashCode('123456')).toMatch(/^[0-9a-f]{64}$/)
  })
})

// The security argument for a six-digit code rests on the pepper: a stolen
// table of hashes is only brute-forceable if the key is known. These tests pin
// that the hash is keyed by the pepper, so a swap to bare SHA-256 or a change
// of pepper source cannot pass unnoticed.
describe('the pepper', () => {
  it('keys the hash: two peppers give two hashes for the same code', () => {
    mutableEnv.AUTH_CODE_PEPPER = 'pepper-one-for-test'
    const first = hashCode('123456')
    mutableEnv.AUTH_CODE_PEPPER = 'pepper-two-for-test'
    const second = hashCode('123456')
    expect(first).not.toBe(second)
  })

  it('is an HMAC-SHA256 under the configured pepper, not a bare digest', () => {
    mutableEnv.AUTH_CODE_PEPPER = 'pepper-one-for-test'
    expect(hashCode('123456')).toBe(
      createHmac('sha256', 'pepper-one-for-test').update('123456').digest('hex')
    )
  })

  it('refuses to hash in production when neither variable is set', () => {
    delete mutableEnv.AUTH_CODE_PEPPER
    delete mutableEnv.NEXTAUTH_SECRET
    mutableEnv.NODE_ENV = 'production'
    expect(() => hashCode('123456')).toThrow('AUTH_CODE_PEPPER')
  })
})

describe('codeMatches', () => {
  it('accepts the right code', () => {
    expect(codeMatches('123456', hashCode('123456'))).toBe(true)
  })

  it('accepts a formatted paste of the right code', () => {
    expect(codeMatches('123 456', hashCode('123456'))).toBe(true)
  })

  it('refuses the wrong code', () => {
    expect(codeMatches('123457', hashCode('123456'))).toBe(false)
  })

  it('refuses empty input', () => {
    expect(codeMatches('', hashCode('123456'))).toBe(false)
  })

  // A malformed or truncated stored hash must refuse, not throw: a throw in
  // the verify route would answer 500 and tell an attacker the row exists.
  it('refuses a malformed stored hash without throwing', () => {
    expect(codeMatches('123456', 'not-a-hash')).toBe(false)
    expect(codeMatches('123456', '')).toBe(false)
  })
})

describe('constants', () => {
  it('pins the values the UI and the spec both depend on', () => {
    expect(CODE_LENGTH).toBe(6)
    expect(CODE_TTL_MS).toBe(5 * 60 * 1000)
    expect(MAX_ATTEMPTS).toBe(5)
    expect(RESEND_AFTER_MS).toBe(60000)
  })
})

describe('redactCode', () => {
  it('redacts one occurrence', () => {
    expect(redactCode('body "Your code is 123456"', '123456')).toBe('body "Your code is [redacted]"')
  })

  it('redacts every occurrence', () => {
    expect(redactCode('123456 then 123456 again', '123456')).toBe('[redacted] then [redacted] again')
  })

  it('leaves unrelated text alone', () => {
    expect(redactCode('SMTP_HOST is not set', '123456')).toBe('SMTP_HOST is not set')
    expect(redactCode('code 654321', '123456')).toBe('code 654321')
  })

  it('is a no-op for an empty or missing code', () => {
    expect(redactCode('some 123456 text', '')).toBe('some 123456 text')
    expect(redactCode('some 123456 text', undefined as unknown as string)).toBe('some 123456 text')
    expect(redactCode('some 123456 text', null as unknown as string)).toBe('some 123456 text')
  })

  it('does not throw on a non-string input', () => {
    expect(() => redactCode(undefined, '123456')).not.toThrow()
    expect(() => redactCode(null, '123456')).not.toThrow()
    expect(() => redactCode({ a: 1 }, '123456')).not.toThrow()
    expect(() => redactCode(Object.create(null), '123456')).not.toThrow()
    expect(redactCode(123456, '123456')).toBe('[redacted]')
    expect(typeof redactCode(undefined, '123456')).toBe('string')
  })
})
