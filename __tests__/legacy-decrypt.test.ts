import crypto from 'crypto'
import { legacyDecryptFromBytes } from '@/lib/crypto/legacy-decrypt'

// Reproduce the OLD encryptToBytes layout: iv(12) | tag(16) | ciphertext.
function oldSeal(plaintext: string, keyHex: string): Buffer {
  const key = Buffer.from(keyHex, 'hex')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), ct])
}

describe('legacyDecryptFromBytes', () => {
  const KEY = '5'.repeat(64)

  it('reads a value sealed in the pre-cutover layout', () => {
    const sealed = oldSeal('old secret', KEY)
    expect(legacyDecryptFromBytes(sealed, KEY)).toBe('old secret')
  })

  it('throws under the wrong static key', () => {
    const sealed = oldSeal('old secret', KEY)
    expect(() => legacyDecryptFromBytes(sealed, '6'.repeat(64))).toThrow()
  })
})
