import { sealJson, openJson } from '@/lib/payroll/crypto'

describe('payroll crypto', () => {
  it('round-trips an object through the DEK', () => {
    const value = { federalRate: 0.22, retirementContribution: 500 }
    const sealed = sealJson(value)
    expect(Buffer.isBuffer(sealed)).toBe(true)
    expect(openJson(sealed)).toEqual(value)
  })

  it('produces ciphertext, not the plaintext bytes', () => {
    const sealed = sealJson({ account: '1234567890' })
    // The account digits must not survive in the sealed buffer.
    expect(sealed.toString('utf8')).not.toContain('1234567890')
  })

  it('round-trips a bare string value', () => {
    const sealed = sealJson('routing:0110000')
    expect(openJson<string>(sealed)).toBe('routing:0110000')
  })

  it('throws on a tampered buffer (GCM tag)', () => {
    const sealed = sealJson({ a: 1 })
    sealed[sealed.length - 1] ^= 0xff
    expect(() => openJson(sealed)).toThrow()
  })
})
