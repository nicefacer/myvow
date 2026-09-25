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

  it('self-initialises on first use when an envelope is present', async () => {
    // In `next dev` the boot hook (instrumentation.ts) runs in a different
    // module graph than the request path, so the cache the getters read can be
    // empty even though init "ran". A getter must then rebuild it synchronously
    // from WRAPPED_DEK rather than throw.
    const { envelope, raw } = await makeEnvelope(2, [2])
    process.env.WRAPPED_DEK = envelope
    expect(isInitialized()).toBe(false)
    expect(activeDek().equals(raw[2])).toBe(true)
    expect(isInitialized()).toBe(true)
  })

  it('fails closed when there is no envelope to initialise from', () => {
    const saved = process.env.WRAPPED_DEK
    delete process.env.WRAPPED_DEK
    try {
      expect(isInitialized()).toBe(false)
      expect(() => activeDek()).toThrow(/WRAPPED_DEK/)
      expect(() => dekForVersion(2)).toThrow(/WRAPPED_DEK/)
    } finally {
      if (saved !== undefined) process.env.WRAPPED_DEK = saved
    }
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
