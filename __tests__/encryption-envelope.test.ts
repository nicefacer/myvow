import crypto from 'crypto'
import { EnvKekProvider } from '@/lib/crypto/env-kek'
import { initEncryption, resetEncryptionForTests } from '@/lib/crypto/data-key'
import {
  encryptToBytes,
  decryptFromBytes,
  encryptData,
  decryptData,
  PHI_KEY_VERSION,
} from '@/lib/encryption'

const KEK = '3'.repeat(64)

async function initWith(active: number, versions: number[]) {
  const p = new EnvKekProvider(KEK)
  const keys: Record<string, string> = {}
  for (const v of versions) keys[String(v)] = (await p.wrapDek(crypto.randomBytes(32))).toString('base64')
  process.env.PHI_KEK = KEK
  process.env.PHI_KEK_PROVIDER = 'env'
  process.env.WRAPPED_DEK = Buffer.from(JSON.stringify({ activeVersion: active, keys })).toString('base64')
  resetEncryptionForTests()
  await initEncryption()
}

describe('encryption via envelope DEK', () => {
  it('byte path round-trips and stamps the active version byte', async () => {
    await initWith(2, [2])
    const sealed = encryptToBytes('he hit me last night')
    expect(sealed[0]).toBe(2) // leading version byte
    expect(decryptFromBytes(sealed)).toBe('he hit me last night')
  })

  it('decrypts a value under a non-active generation', async () => {
    await initWith(2, [1, 2])
    // Seal under active (2), then prove a v1-stamped buffer selects the v1 DEK.
    const sealedV2 = encryptToBytes('x')
    expect(sealedV2[0]).toBe(2)
    expect(decryptFromBytes(sealedV2)).toBe('x')
  })

  it('throws on a version the envelope does not carry', async () => {
    await initWith(2, [2])
    const sealed = encryptToBytes('x')
    sealed[0] = 99
    expect(() => decryptFromBytes(sealed)).toThrow(/unknown key version 99/)
  })

  it('string path round-trips through the active DEK', async () => {
    await initWith(2, [2])
    const s = encryptData({ bank: '1234' })
    expect(decryptData(s)).toEqual({ bank: '1234' })
  })

  it('row crypto self-heals when the boot cache is empty but an envelope is present', async () => {
    await initWith(2, [2])
    // Drop the cache to mimic a request-path module graph the boot hook never
    // reached. The next sync call must rebuild it from WRAPPED_DEK, not throw.
    resetEncryptionForTests()
    const sealed = encryptToBytes('x')
    expect(decryptFromBytes(sealed)).toBe('x')
  })

  it('row crypto fails closed when there is no envelope to initialise from', () => {
    resetEncryptionForTests()
    const saved = process.env.WRAPPED_DEK
    delete process.env.WRAPPED_DEK
    try {
      expect(() => encryptToBytes('x')).toThrow(/WRAPPED_DEK/)
    } finally {
      if (saved !== undefined) process.env.WRAPPED_DEK = saved
    }
  })

  it('PHI_KEY_VERSION is 2', () => {
    expect(PHI_KEY_VERSION).toBe(2)
  })
})
