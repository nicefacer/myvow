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

/** Reads and validates the WRAPPED_DEK envelope, or throws with a clear reason. */
function readEnvelope(): WrappedDekEnvelope {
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
  return envelope
}

/**
 * Unwraps every DEK generation in WRAPPED_DEK once and caches the raw keys.
 *
 * This is the only asynchronous point in the crypto layer. The row-crypto
 * functions read the cache synchronously afterward, so the twelve call sites
 * never became async. Idempotent: a second call rebuilds the cache, which is
 * what a test that swaps envelopes wants.
 */
export async function initEncryption(provider?: KekProvider): Promise<void> {
  const envelope = readEnvelope()
  const kek = provider ?? selectKekProvider()
  const next = new Map<number, Buffer>()
  for (const [version, wrappedB64] of Object.entries(envelope.keys)) {
    next.set(Number(version), await kek.unwrapDek(Buffer.from(wrappedB64, 'base64')))
  }
  cache = next
  active = envelope.activeVersion
}

/**
 * Populate the cache from a synchronous call site.
 *
 * `initEncryption` is meant to run once at boot (see instrumentation.ts), but in
 * `next dev` the instrumentation module and the RSC route handlers are compiled
 * into separate module graphs, so the singleton the boot hook fills is not the
 * one the request path reads -- every crypto call would then throw NOT_INIT even
 * though the boot hook "ran". Rather than thread an async init through the
 * dozen-plus synchronous crypto call sites, self-heal here: when the cache is
 * empty and the active KEK can unwrap in-process (the env provider), rebuild it
 * synchronously on demand. A provider that must go out of process (Azure Key
 * Vault) has no sync unwrap, so it still depends on the boot hook and this
 * throws NOT_INIT for it -- unchanged behaviour there.
 */
export function ensureInitialized(): void {
  if (cache) return
  const kek = selectKekProvider()
  if (!kek.unwrapDekSync) throw new Error(NOT_INIT)
  const envelope = readEnvelope()
  const next = new Map<number, Buffer>()
  for (const [version, wrappedB64] of Object.entries(envelope.keys)) {
    next.set(Number(version), kek.unwrapDekSync(Buffer.from(wrappedB64, 'base64')))
  }
  cache = next
  active = envelope.activeVersion
}

/**
 * True once the DEK cache is populated. A pure query -- it never triggers the
 * lazy self-init, so callers that only want to know the current state (the boot
 * hook, tests) are not surprised by side effects.
 */
export function isInitialized(): boolean {
  return cache !== null
}

export function activeVersion(): number {
  ensureInitialized()
  return active
}

export function activeDek(): Buffer {
  ensureInitialized()
  return dekForVersion(active)
}

export function dekForVersion(v: number): Buffer {
  ensureInitialized()
  const dek = cache!.get(v)
  if (!dek) throw new Error(`unknown key version ${v}; not present in WRAPPED_DEK`)
  return dek
}

/** Test-only: clears the cache so a test can init a fresh envelope. */
export function resetEncryptionForTests(): void {
  cache = null
  active = 0
}
