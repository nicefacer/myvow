import crypto from 'crypto'
import { EnvKekProvider } from '@/lib/crypto/env-kek'

const KEK = '0'.repeat(64) // 32 bytes hex

describe('EnvKekProvider', () => {
  it('unwrap(wrap(dek)) returns the original dek', async () => {
    const p = new EnvKekProvider(KEK)
    const dek = crypto.randomBytes(32)
    const wrapped = await p.wrapDek(dek)
    expect(wrapped.equals(dek)).toBe(false) // actually wrapped, not passed through
    const back = await p.unwrapDek(wrapped)
    expect(back.equals(dek)).toBe(true)
  })

  it('rejects a tampered wrapped blob (GCM tag fails)', async () => {
    const p = new EnvKekProvider(KEK)
    const wrapped = await p.wrapDek(crypto.randomBytes(32))
    wrapped[wrapped.length - 1] ^= 0xff
    await expect(p.unwrapDek(wrapped)).rejects.toThrow()
  })

  it('cannot unwrap under a different KEK', async () => {
    const wrapped = await new EnvKekProvider(KEK).wrapDek(crypto.randomBytes(32))
    await expect(new EnvKekProvider('1'.repeat(64)).unwrapDek(wrapped)).rejects.toThrow()
  })

  it('rejects a KEK that is not 32 bytes', () => {
    expect(() => new EnvKekProvider('abcd')).toThrow(/32 bytes/)
  })

  it('keyId is "env"', () => {
    expect(new EnvKekProvider(KEK).keyId).toBe('env')
  })
})
