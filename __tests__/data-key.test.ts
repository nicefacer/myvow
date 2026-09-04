import crypto from 'crypto'
import { EnvKekProvider } from '@/lib/crypto/env-kek'
import {
  initEncryption,
  activeDek,
  activeVersion,
  dekForVersion,
  isInitialized,
  resetEncryptionForTests,
} from '@/lib/crypto/data-key'

const KEK = '2'.repeat(64)

// Build a WRAPPED_DEK envelope with the given versions, wrapping fresh DEKs.
async function makeEnvelope(active: number, versions: number[]) {
  const p = new EnvKekProvider(KEK)
  const keys: Record<string, string> = {}
  const raw: Record<number, Buffer> = {}
  for (const v of versions) {
    const dek = crypto.randomBytes(32)
    raw[v] = dek
    keys[String(v)] = (await p.wrapDek(dek)).toString('base64')
  }
  const envelope = Buffer.from(JSON.stringify({ activeVersion: active, keys })).toString('base64')
  return { envelope, raw }
}

describe('data-key', () => {
  beforeEach(() => {
    resetEncryptionForTests()
    process.env.PHI_KEK = KEK
    process.env.PHI_KEK_PROVIDER = 'env'
  })

  it('throws before init', () => {
    expect(isInitialized()).toBe(false)
    expect(() => activeDek()).toThrow(/not initialized/)
    expect(() => dekForVersion(2)).toThrow(/not initialized/)
  })

  it('loads every generation and exposes the active one', async () => {
    const { envelope, raw } = await makeEnvelope(2, [1, 2])
    process.env.WRAPPED_DEK = envelope
    await initEncryption()
    expect(isInitialized()).toBe(true)
    expect(activeVersion()).toBe(2)
    expect(activeDek().equals(raw[2])).toBe(true)
    expect(dekForVersion(1).equals(raw[1])).toBe(true)
    expect(dekForVersion(2).equals(raw[2])).toBe(true)
  })

  it('throws for a version not in the envelope', async () => {
    const { envelope } = await makeEnvelope(2, [2])
    process.env.WRAPPED_DEK = envelope
    await initEncryption()
    expect(() => dekForVersion(99)).toThrow(/unknown key version/)
  })

  it('refuses to init without WRAPPED_DEK', async () => {
    delete process.env.WRAPPED_DEK
    await expect(initEncryption()).rejects.toThrow(/WRAPPED_DEK/)
  })
})
