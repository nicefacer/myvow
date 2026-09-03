import type { KekProvider } from '@/lib/crypto/kek-provider'
import { selectKekProvider } from '@/lib/crypto/kek-factory'

/** The stored envelope: which generation is active, and each wrapped DEK. */
export interface WrappedDekEnvelope {
  activeVersion: number
  /** version number (as string key) -> base64 wrapped DEK */
  keys: Record<string, string>
}

let cache: Map<number, Buffer> | null = null
let active = 0

const NOT_INIT = 'encryption not initialized -- initEncryption() must run at boot'

/**
 * Unwraps every DEK generation in WRAPPED_DEK once and caches the raw keys.
 *
 * This is the only asynchronous point in the crypto layer. The row-crypto
 * functions read the cache synchronously afterward, so the twelve call sites
 * never became async. Idempotent: a second call rebuilds the cache, which is
 * what a test that swaps envelopes wants.
 */
export async function initEncryption(provider?: KekProvider): Promise<void> {
  const raw = process.env.WRAPPED_DEK
  if (!raw) throw new Error('WRAPPED_DEK is not set; refusing to start with no data key')

  let envelope: WrappedDekEnvelope
  try {
    envelope = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'))
  } catch {
    throw new Error('WRAPPED_DEK is not valid base64 JSON')
  }
  if (!envelope.activeVersion || !envelope.keys?.[String(envelope.activeVersion)]) {
    throw new Error('WRAPPED_DEK envelope has no active key')
  }

  const kek = provider ?? selectKekProvider()
  const next = new Map<number, Buffer>()
  for (const [version, wrappedB64] of Object.entries(envelope.keys)) {
    next.set(Number(version), await kek.unwrapDek(Buffer.from(wrappedB64, 'base64')))
  }
  cache = next
  active = envelope.activeVersion
}

export function isInitialized(): boolean {
  return cache !== null
}

export function activeVersion(): number {
  if (!cache) throw new Error(NOT_INIT)
  return active
}

export function activeDek(): Buffer {
  if (!cache) throw new Error(NOT_INIT)
  return dekForVersion(active)
}

export function dekForVersion(v: number): Buffer {
  if (!cache) throw new Error(NOT_INIT)
  const dek = cache.get(v)
  if (!dek) throw new Error(`unknown key version ${v}; not present in WRAPPED_DEK`)
  return dek
}

/** Test-only: clears the cache so a test can init a fresh envelope. */
export function resetEncryptionForTests(): void {
  cache = null
  active = 0
}
