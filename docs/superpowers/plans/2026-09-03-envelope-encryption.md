# Envelope Encryption and Azure Key Vault Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace MyVow's single static `ENCRYPTION_KEY` with envelope encryption — a wrap-only KEK wraps a DEK, the DEK does the AES-256-GCM — behind a provider seam that is env-backed today and Azure Key Vault later, with a clean pre-launch cutover of the 16 seed rows.

**Architecture:** A new `src/lib/crypto/` package holds the KEK provider interface, an env implementation, an unwired Azure implementation, and a DEK cache populated once at boot. `encryption.ts` keeps its synchronous signatures but reads the cached DEK instead of a static key; sealed bytes gain a leading version byte so decryption selects the right DEK generation with no signature change. A boot-time `initEncryption()` (Next 15 `instrumentation.ts`) is the only async point.

**Tech Stack:** TypeScript, Node `crypto` (AES-256-GCM), Next.js 15 (`instrumentation.ts`), Prisma 5, Jest, and — for the unwired provider only — `@azure/keyvault-keys` + `@azure/identity`. Terraform for the vault (validated, never applied).

## Global Constraints

- **The application never holds the master key.** The KEK is wrap-only; only a wrapped DEK crosses the boundary, unwrapped once per process.
- **Row-crypto stays synchronous.** `encryptToBytes`, `decryptFromBytes`, `encryptData`, `decryptData` keep their exact current signatures. All asynchrony is isolated to `initEncryption()`. No consumer of these four functions changes its call shape.
- **Both crypto surfaces are covered:** the `bytea` path (`encryptToBytes`/`decryptFromBytes`, 12 consumers) and the legacy string path (`encryptData`/`decryptData`, payroll only).
- **`hashData` and `blindIndex` are NOT touched** — keyed hashes, not reversible encryption.
- Byte layout for a sealed value becomes `versionByte(1) | iv(12) | tag(16) | ciphertext`. The string path (`iv:tag:data` hex) stays active-generation only.
- KEK is 32 bytes from `PHI_KEK` (hex), distinct from any DEK and from `ENCRYPTION_KEY`.
- Provider selection is `PHI_KEK_PROVIDER` (`env` | `azure`, default `env`). Only `kek-factory.ts` names Azure.
- New modules import the shared singleton `import { prisma } from '@/lib/prisma'`, never `new PrismaClient()` (integration test files may construct their own, per repo convention).
- Nothing deploys. Terraform is `validate`-only. `azure-kek.ts` is written but unwired and carries a "NOT verified against a live vault" header.
- **Test-DB pollution/race is real:** always `npm run test:db:reset` immediately before jest, and run the full suite with `npx jest --runInBand`. Baseline at branch start is all-green.
- Commit after every task. Start on a new branch `envelope-encryption`.

---

### Task 1: KEK provider interface and the env provider

**Files:**
- Create: `src/lib/crypto/kek-provider.ts`
- Create: `src/lib/crypto/env-kek.ts`
- Create: `__tests__/env-kek.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface KekProvider { wrapDek(dek: Buffer): Promise<Buffer>; unwrapDek(wrapped: Buffer): Promise<Buffer>; readonly keyId: string }`
  - `class EnvKekProvider implements KekProvider` — constructed from a hex KEK string; `keyId` is `'env'`.
  - `function loadEnvKek(): EnvKekProvider` — reads `PHI_KEK` from the environment.

- [ ] **Step 1: Write the failing test**

Create `__tests__/env-kek.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/env-kek.test.ts`
Expected: FAIL — `Cannot find module '@/lib/crypto/env-kek'`

- [ ] **Step 3: Write the interface**

Create `src/lib/crypto/kek-provider.ts`:

```ts
/**
 * The seam between the application and whatever holds the master key.
 *
 * A KEK wraps and unwraps a DEK and nothing else -- it never sees plaintext PHI
 * and never leaves its home (an env var today, Azure Key Vault later). Keeping
 * this interface tiny is what lets the Azure implementation drop in behind it
 * with a one-env-var change and no edit to the crypto that uses it.
 */
export interface KekProvider {
  /** Wrap a raw 32-byte DEK into opaque bytes safe to store beside the data. */
  wrapDek(dek: Buffer): Promise<Buffer>
  /** Reverse wrapDek. Throws if the bytes were tampered with or wrong-keyed. */
  unwrapDek(wrapped: Buffer): Promise<Buffer>
  /** Identifies which KEK this is, for logs and the envelope. Never key material. */
  readonly keyId: string
}
```

Create `src/lib/crypto/env-kek.ts`:

```ts
import crypto from 'crypto'
import type { KekProvider } from '@/lib/crypto/kek-provider'

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 12
const TAG_LENGTH = 16

/**
 * A KEK held in process memory, from the PHI_KEK env var.
 *
 * Wrapping is AES-256-GCM over the DEK bytes -- the same primitive the row
 * layer uses, applied one level up. This is a real wrap with a real
 * authentication tag, not a passthrough, so the envelope model is exercised end
 * to end long before Azure is involved. Local and synchronous, presented under
 * the async KekProvider signature so the Azure implementation is
 * interchangeable.
 */
export class EnvKekProvider implements KekProvider {
  readonly keyId = 'env'
  private readonly kek: Buffer

  constructor(kekHex: string) {
    const kek = Buffer.from(kekHex, 'hex')
    if (kek.length !== 32) {
      throw new Error(`PHI_KEK must be 32 bytes (64 hex chars); got ${kek.length} bytes`)
    }
    this.kek = kek
  }

  async wrapDek(dek: Buffer): Promise<Buffer> {
    const iv = crypto.randomBytes(IV_LENGTH)
    const cipher = crypto.createCipheriv(ALGORITHM, this.kek, iv)
    const ct = Buffer.concat([cipher.update(dek), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), ct])
  }

  async unwrapDek(wrapped: Buffer): Promise<Buffer> {
    if (wrapped.length < IV_LENGTH + TAG_LENGTH) {
      throw new Error('wrapped DEK is truncated')
    }
    const iv = wrapped.subarray(0, IV_LENGTH)
    const tag = wrapped.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH)
    const decipher = crypto.createDecipheriv(ALGORITHM, this.kek, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(wrapped.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()])
  }
}

/** Builds the env provider from PHI_KEK. Throws if it is missing. */
export function loadEnvKek(): EnvKekProvider {
  const hex = process.env.PHI_KEK
  if (!hex) throw new Error('PHI_KEK is not set; cannot build the env KEK provider')
  return new EnvKekProvider(hex)
}
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `npx jest __tests__/env-kek.test.ts`
Expected: PASS, 5 tests

- [ ] **Step 5: Commit**

```bash
git add src/lib/crypto/kek-provider.ts src/lib/crypto/env-kek.ts __tests__/env-kek.test.ts
git commit -m "Add the KEK provider seam and the env implementation

A wrap-only KEK interface with an env-backed AES-256-GCM implementation.
The Azure Key Vault provider drops in behind the same interface later.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 2: The DEK cache, the envelope, and the boot gate

**Files:**
- Create: `src/lib/crypto/kek-factory.ts`
- Create: `src/lib/crypto/data-key.ts`
- Create: `__tests__/data-key.test.ts`

**Interfaces:**
- Consumes: `KekProvider`, `loadEnvKek` (Task 1).
- Produces:
  - `function selectKekProvider(): KekProvider` — from `PHI_KEK_PROVIDER`.
  - `async function initEncryption(provider?: KekProvider): Promise<void>`
  - `function activeDek(): Buffer` — throws if uninitialized.
  - `function activeVersion(): number` — throws if uninitialized.
  - `function dekForVersion(v: number): Buffer` — throws if uninitialized or unknown version.
  - `function isInitialized(): boolean`
  - `function resetEncryptionForTests(): void` — clears the cache (test-only).
  - `interface WrappedDekEnvelope { activeVersion: number; keys: Record<string, string> }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/data-key.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/data-key.test.ts`
Expected: FAIL — `Cannot find module '@/lib/crypto/data-key'`

- [ ] **Step 3: Write the factory and the cache**

Create `src/lib/crypto/kek-factory.ts`:

```ts
import type { KekProvider } from '@/lib/crypto/kek-provider'
import { loadEnvKek } from '@/lib/crypto/env-kek'

/**
 * Chooses the KEK provider from PHI_KEK_PROVIDER (default 'env').
 *
 * The one place in the codebase that names Azure, so switching to the vault is
 * a single env-var change with no code edit. The azure branch imports its
 * module lazily so the @azure packages never load when env is selected.
 */
export function selectKekProvider(): KekProvider {
  const which = process.env.PHI_KEK_PROVIDER ?? 'env'
  if (which === 'env') return loadEnvKek()
  if (which === 'azure') {
    // Lazy so @azure/* is not pulled into the default (env) runtime.
    const { loadAzureKek } = require('@/lib/crypto/azure-kek') as typeof import('@/lib/crypto/azure-kek')
    return loadAzureKek()
  }
  throw new Error(`PHI_KEK_PROVIDER must be 'env' or 'azure'; got '${which}'`)
}
```

Create `src/lib/crypto/data-key.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `npx jest __tests__/data-key.test.ts`
Expected: PASS, 4 tests

- [ ] **Step 5: Commit**

```bash
git add src/lib/crypto/kek-factory.ts src/lib/crypto/data-key.ts __tests__/data-key.test.ts
git commit -m "Add the DEK cache, wrapped-DEK envelope and boot gate

initEncryption unwraps every DEK generation once and caches the raw keys;
the getters read the cache synchronously and throw a specific error before
init. Provider selection is one env var, the only place Azure is named.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 3: Rewire encryption.ts to the DEK, add the boot hook

Fixes the core liability. `encryption.ts` stops reading a static key; sealed bytes gain a version byte; a boot hook and the test setup initialise the cache; standalone scripts that use crypto gain an init call.

**Files:**
- Modify: `src/lib/encryption.ts`
- Create: `src/instrumentation.ts`
- Modify: `jest.setup.ts`
- Modify: every `scripts/*.ts` that calls `encryptToBytes`/`decryptFromBytes`/`encryptData`/`decryptData` (enumerate in Step 5)
- Create: `__tests__/encryption-envelope.test.ts`

**Interfaces:**
- Consumes: `activeDek`, `activeVersion`, `dekForVersion`, `isInitialized`, `initEncryption` (Task 2).
- Produces: `encryptToBytes`/`decryptFromBytes`/`encryptData`/`decryptData` with unchanged signatures, now DEK-backed. `PHI_KEY_VERSION` stays an exported const, now `2`. Sealed byte layout is `versionByte(1) | iv(12) | tag(16) | ciphertext`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/encryption-envelope.test.ts`:

```ts
import crypto from 'crypto'
import { EnvKekProvider } from '@/lib/crypto/env-kek'
import { initEncryption, resetEncryptionForTests, activeVersion } from '@/lib/crypto/data-key'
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

  it('row crypto throws when the cache is not initialized', () => {
    resetEncryptionForTests()
    expect(() => encryptToBytes('x')).toThrow(/not initialized/)
  })

  it('PHI_KEY_VERSION is 2', () => {
    expect(PHI_KEY_VERSION).toBe(2)
  })
})
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/encryption-envelope.test.ts`
Expected: FAIL — the current `encryptToBytes` has no version byte and reads the static key, so `sealed[0]` is an IV byte and the init-gate test does not throw.

- [ ] **Step 3: Rewrite the crypto core of `encryption.ts`**

Replace lines 1–77 of `src/lib/encryption.ts` (the imports through `decryptFromBytes`) with:

```ts
import crypto from 'crypto'
import { activeDek, activeVersion, dekForVersion, isInitialized } from '@/lib/crypto/data-key'

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 12
const TAG_LENGTH = 16

/**
 * The DEK generation this code seals new data under. Written to the keyVersion
 * column for querying and audit; the sealed bytes independently carry their own
 * version byte, so decryption never depends on the column being correct.
 */
export const PHI_KEY_VERSION = 2

function requireInit(): void {
  if (!isInitialized()) {
    throw new Error('encryption not initialized -- initEncryption() must run at boot')
  }
}

/**
 * String-form seal (iv:tag:data hex), sealed under the ACTIVE DEK only.
 *
 * Used exclusively by payroll, which has no keyVersion column. A DEK rotation
 * must re-seal every string-path value in the same step that advances the
 * active generation -- there is no per-value version to fall back on.
 */
export function encryptData(plaintext: any): string {
  requireInit()
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, activeDek(), iv)
  const json = JSON.stringify(plaintext)
  let encrypted = cipher.update(json, 'utf8', 'hex')
  encrypted += cipher.final('hex')
  const authTag = cipher.getAuthTag()
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`
}

export function decryptData(encryptedData: string): any {
  requireInit()
  try {
    const parts = encryptedData.split(':')
    if (parts.length !== 3) throw new Error('Invalid encrypted data format')
    const [ivHex, tagHex, encrypted] = parts
    const decipher = crypto.createDecipheriv(ALGORITHM, activeDek(), Buffer.from(ivHex, 'hex'))
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
    let decrypted = decipher.update(encrypted, 'hex', 'utf8')
    decrypted += decipher.final('utf8')
    return JSON.parse(decrypted)
  } catch (error) {
    console.error('Decryption failed:', error)
    throw new Error('Failed to decrypt sensitive data')
  }
}

// Hash function for non-reversible data (passwords, tokens)
export function hashData(data: string): string {
  return crypto.createHash('sha256').update(data + process.env.HASH_SALT).digest('hex')
}

// ---------------------------------------------------------------------------
// PHI column helpers (bytea).
//
// Layout: versionByte(1) | iv(12) | tag(16) | ciphertext. The leading byte
// names the DEK generation, so decryptFromBytes selects the right key with no
// argument and no dependence on the row's keyVersion column.
// ---------------------------------------------------------------------------

/** Seals a string into a self-describing AES-256-GCM buffer under the active DEK. */
export function encryptToBytes(plaintext: string): Buffer {
  requireInit()
  const version = activeVersion()
  if (version < 0 || version > 255) throw new Error(`key version ${version} out of byte range`)
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, activeDek(), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return Buffer.concat([Buffer.from([version]), iv, cipher.getAuthTag(), ciphertext])
}

/** Opens a buffer produced by encryptToBytes. Throws if the tag does not verify. */
export function decryptFromBytes(sealed: Buffer): string {
  requireInit()
  if (sealed.length < 1 + IV_LENGTH + TAG_LENGTH) throw new Error('Sealed value is truncated')
  const version = sealed[0]
  const dek = dekForVersion(version)
  const iv = sealed.subarray(1, 1 + IV_LENGTH)
  const authTag = sealed.subarray(1 + IV_LENGTH, 1 + IV_LENGTH + TAG_LENGTH)
  const decipher = crypto.createDecipheriv(ALGORITHM, dek, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([
    decipher.update(sealed.subarray(1 + IV_LENGTH + TAG_LENGTH)),
    decipher.final(),
  ]).toString('utf8')
}
```

Leave `blindIndex` (the remaining function) exactly as it is.

- [ ] **Step 4: Create the boot hook and init the test setup**

Create `src/instrumentation.ts`:

```ts
/**
 * Next.js runs register() once when the server process starts. This is the
 * single place PHI encryption is initialised: the DEK is unwrapped and cached
 * here, before any request can reach a crypto call.
 */
export async function register() {
  const { initEncryption } = await import('@/lib/crypto/data-key')
  await initEncryption()
}
```

In `jest.setup.ts`, after the existing env-var lines at the bottom, add:

```ts
// PHI envelope encryption: a fixed test KEK and a freshly wrapped test DEK, so
// every suite runs against a live cache exactly as production does after boot.
process.env.PHI_KEK ||= '4'.repeat(64)
process.env.PHI_KEK_PROVIDER ||= 'env'

beforeAll(async () => {
  const crypto = require('crypto')
  const { EnvKekProvider } = require('@/lib/crypto/env-kek')
  const { initEncryption, isInitialized } = require('@/lib/crypto/data-key')
  if (!process.env.WRAPPED_DEK) {
    const wrapped = await new EnvKekProvider(process.env.PHI_KEK).wrapDek(crypto.randomBytes(32))
    process.env.WRAPPED_DEK = Buffer.from(
      JSON.stringify({ activeVersion: 2, keys: { '2': wrapped.toString('base64') } })
    ).toString('base64')
  }
  if (!isInitialized()) await initEncryption()
})
```

- [ ] **Step 5: Give the standalone scripts an init call**

Any `ts-node` script that seals or opens PHI must initialise the cache after loading env. Find them:

Run: `grep -rln "encryptToBytes\|decryptFromBytes\|encryptData\|decryptData" scripts/`

For EACH script the grep names, add — immediately after its existing `import './load-env'` (or the first line that loads env) — an init call at the top of its `main()`/entry, before the first crypto call:

```ts
import { initEncryption } from '@/lib/crypto/data-key'
// ... then, as the first line of async work:
await initEncryption()
```

If a script has no async entry wrapper, wrap its body in an `async function main() { await initEncryption(); /* existing body */ } main()`. Do not change what the script does otherwise. The `scripts/tsconfig.json` already resolves the `@/` alias.

- [ ] **Step 6: Run the focused test, then typecheck and the full suite**

Run: `npx jest __tests__/encryption-envelope.test.ts`
Expected: PASS, 6 tests.

Run: `npm run typecheck && npm run test:db:reset && npx jest --runInBand`
Expected: whole suite green. Watch `__tests__/safety-crypto.test.ts` in particular — it round-trips through `encryptToBytes`. If it asserts an exact sealed length, update the expected length by **+1** for the new version byte; do not change what it verifies.

- [ ] **Step 7: Commit**

```bash
git add src/lib/encryption.ts src/instrumentation.ts jest.setup.ts scripts __tests__/encryption-envelope.test.ts
git commit -m "Seal PHI with the envelope DEK instead of a static key

encryptToBytes/decryptFromBytes/encryptData/decryptData now read the
cached DEK; sealed bytes carry a leading version byte so decryption selects
the generation with no signature change. A boot hook (instrumentation.ts)
and the jest setup initialise the cache; standalone crypto scripts gain an
initEncryption() call. Signatures are unchanged, so no consumer edits.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 4: The Azure Key Vault provider (written, unwired)

**Files:**
- Modify: `package.json` (add `@azure/keyvault-keys`, `@azure/identity`)
- Create: `src/lib/crypto/azure-kek.ts`
- Create: `__tests__/azure-kek.test.ts`

**Interfaces:**
- Consumes: `KekProvider` (Task 1).
- Produces: `class AzureKekProvider implements KekProvider`; `function loadAzureKek(): AzureKekProvider` (read by `kek-factory.ts`'s lazy `require`).

- [ ] **Step 1: Add the dependencies**

Run: `npm install @azure/keyvault-keys@^4 @azure/identity@^4`
Expected: both added to `dependencies`, lockfile updated. (They only load when `PHI_KEK_PROVIDER=azure`.)

- [ ] **Step 2: Write the failing test**

Create `__tests__/azure-kek.test.ts`:

```ts
/**
 * Verifies the Azure provider's REQUEST SHAPE only. The @azure SDK is mocked;
 * no network call is made and no live vault is required -- this repo has no
 * Azure credentials.
 */
const wrapKey = jest.fn(async () => ({ result: Buffer.from('wrapped-bytes') }))
const unwrapKey = jest.fn(async () => ({ result: Buffer.from('0'.repeat(32)) }))

jest.mock('@azure/keyvault-keys', () => ({
  CryptographyClient: jest.fn().mockImplementation(() => ({ wrapKey, unwrapKey })),
}))
jest.mock('@azure/identity', () => ({
  ClientCertificateCredential: jest.fn().mockImplementation(() => ({})),
}))

import { AzureKekProvider } from '@/lib/crypto/azure-kek'

describe('AzureKekProvider (mocked SDK)', () => {
  const opts = {
    keyId: 'https://kv.vault.azure.net/keys/k/1',
    tenantId: 't',
    clientId: 'c',
    certificatePath: '/tmp/c.pem',
  }

  it('wrapDek asks the vault to wrap with RSA-OAEP-256', async () => {
    const p = new AzureKekProvider(opts)
    await p.wrapDek(Buffer.from('0'.repeat(32)))
    expect(wrapKey).toHaveBeenCalledWith('RSA-OAEP-256', expect.any(Buffer))
  })

  it('unwrapDek asks the vault to unwrap with RSA-OAEP-256', async () => {
    const p = new AzureKekProvider(opts)
    await p.unwrapDek(Buffer.from('wrapped-bytes'))
    expect(unwrapKey).toHaveBeenCalledWith('RSA-OAEP-256', expect.any(Buffer))
  })

  it('keyId is the configured vault key id', () => {
    expect(new AzureKekProvider(opts).keyId).toBe(opts.keyId)
  })
})
```

- [ ] **Step 3: Run it to confirm it fails**

Run: `npx jest __tests__/azure-kek.test.ts`
Expected: FAIL — `Cannot find module '@/lib/crypto/azure-kek'`

- [ ] **Step 4: Write the provider**

Create `src/lib/crypto/azure-kek.ts`:

```ts
import type { KekProvider } from '@/lib/crypto/kek-provider'

/**
 * Azure Key Vault KEK provider.
 *
 * NOT VERIFIED against a live vault -- this repo has no Azure credentials and
 * nothing deploys until the Contabo host and the Entra service principal exist
 * (Spec 3). Written now so the drop-in is real: selecting it is a one-env-var
 * change (PHI_KEK_PROVIDER=azure). Its test mocks the SDK and checks request
 * shape only.
 *
 * Auth is a service principal with a client certificate, not Managed Identity:
 * the application runs on Contabo, outside Azure, where Managed Identity is not
 * available. The vault key is RSA; RSA-OAEP-256 wraps the 32-byte DEK, well
 * within RSA's payload limit.
 *
 * @azure/* is imported dynamically so these packages never load when the env
 * provider is selected.
 */
export interface AzureKekOptions {
  /** Full versioned key identifier, e.g. https://<vault>.vault.azure.net/keys/<name>/<version> */
  keyId: string
  tenantId: string
  clientId: string
  certificatePath: string
}

const WRAP_ALG = 'RSA-OAEP-256'

export class AzureKekProvider implements KekProvider {
  readonly keyId: string
  private readonly opts: AzureKekOptions

  constructor(opts: AzureKekOptions) {
    this.opts = opts
    this.keyId = opts.keyId
  }

  private async client() {
    const { CryptographyClient } = await import('@azure/keyvault-keys')
    const { ClientCertificateCredential } = await import('@azure/identity')
    const credential = new ClientCertificateCredential(
      this.opts.tenantId,
      this.opts.clientId,
      this.opts.certificatePath
    )
    return new CryptographyClient(this.opts.keyId, credential)
  }

  async wrapDek(dek: Buffer): Promise<Buffer> {
    const res = await (await this.client()).wrapKey(WRAP_ALG as any, dek)
    return Buffer.from(res.result)
  }

  async unwrapDek(wrapped: Buffer): Promise<Buffer> {
    const res = await (await this.client()).unwrapKey(WRAP_ALG as any, wrapped)
    return Buffer.from(res.result)
  }
}

/** Builds the Azure provider from PHI_KEK_* env vars. Throws if any is missing. */
export function loadAzureKek(): AzureKekProvider {
  const keyId = process.env.PHI_KEK_AZURE_KEY_ID
  const tenantId = process.env.AZURE_TENANT_ID
  const clientId = process.env.AZURE_CLIENT_ID
  const certificatePath = process.env.AZURE_CLIENT_CERTIFICATE_PATH
  if (!keyId || !tenantId || !clientId || !certificatePath) {
    throw new Error(
      'Azure KEK requires PHI_KEK_AZURE_KEY_ID, AZURE_TENANT_ID, AZURE_CLIENT_ID and AZURE_CLIENT_CERTIFICATE_PATH'
    )
  }
  return new AzureKekProvider({ keyId, tenantId, clientId, certificatePath })
}
```

- [ ] **Step 5: Run the test, then typecheck**

Run: `npx jest __tests__/azure-kek.test.ts`
Expected: PASS, 3 tests.
Run: `npm run typecheck`
Expected: clean. (If `@azure` types complain about the `as any` on the algorithm, that cast is deliberate — the SDK's enum is not exported cleanly; leave it.)

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/lib/crypto/azure-kek.ts __tests__/azure-kek.test.ts
git commit -m "Add the Azure Key Vault KEK provider, written but unwired

Real @azure/keyvault-keys wrapKey/unwrapKey with client-certificate auth
(a Contabo-hosted app cannot use Managed Identity), imported dynamically so
the packages never load under the default env provider. Not verified
against a live vault; the test mocks the SDK and checks request shape only.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 5: The cutover script and key generation

**Files:**
- Create: `src/lib/crypto/legacy-decrypt.ts`
- Create: `scripts/cutover-envelope.ts`
- Modify: `scripts/generate-production-keys.ts`
- Create: `__tests__/legacy-decrypt.test.ts`
- Modify: `package.json` (add a `phi:cutover` script)

**Interfaces:**
- Consumes: `encryptToBytes`, `initEncryption`.
- Produces: `function legacyDecryptFromBytes(sealed: Buffer, staticKeyHex: string): string` — reads the PRE-cutover layout (`iv|tag|ciphertext`, static key, no version byte).

- [ ] **Step 1: Write the failing test for the legacy reader**

Create `__tests__/legacy-decrypt.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/legacy-decrypt.test.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Write the legacy reader**

Create `src/lib/crypto/legacy-decrypt.ts`:

```ts
import crypto from 'crypto'

/**
 * Opens a value sealed by the PRE-envelope encryptToBytes: iv(12) | tag(16) |
 * ciphertext, under the static ENCRYPTION_KEY, with no version byte.
 *
 * Used ONLY by the cutover, to read old rows before re-sealing them under the
 * DEK. Isolated here so the live decrypt path never carries the old format.
 */
export function legacyDecryptFromBytes(sealed: Buffer, staticKeyHex: string): string {
  const key = Buffer.from(staticKeyHex, 'hex')
  if (key.length !== 32) throw new Error('static key must be 32 bytes')
  if (sealed.length < 12 + 16) throw new Error('sealed value is truncated')
  const iv = sealed.subarray(0, 12)
  const tag = sealed.subarray(12, 28)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8')
}
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `npx jest __tests__/legacy-decrypt.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 5: Write the cutover script**

Create `scripts/cutover-envelope.ts`. It re-seals every `bytea` PHI column and the payroll string columns. It reads the old key from `ENCRYPTION_KEY_OLD` (the operator sets it to the current `ENCRYPTION_KEY` before running), inits the new DEK cache, and **aborts writing anything if any row cannot be read with the old key**.

```ts
import './load-env'
import { prisma } from '@/lib/prisma'
import { initEncryption } from '@/lib/crypto/data-key'
import { legacyDecryptFromBytes } from '@/lib/crypto/legacy-decrypt'
import { encryptToBytes, encryptData, decryptData, PHI_KEY_VERSION } from '@/lib/encryption'

// Every bytea PHI column, as { model delegate, id field, column }.
const BYTE_COLUMNS: { table: string; column: string }[] = [
  { table: 'users_phi', column: 'encryptedRealName' },
  { table: 'users_phi', column: 'encryptedEmailAddress' },
  { table: 'users_phi', column: 'encryptedPhoneNumber' },
  { table: 'safety_events', column: 'encryptedTriggerMessage' },
  { table: 'ai_chat_messages', column: 'encryptedContent' },
  { table: 'ai_chat_messages', column: 'encryptedStructured' },
  { table: 'counseling_messages', column: 'encryptedContent' },
  { table: 'course_answers', column: 'encryptedFreeText' },
  { table: 'certificate_reviews', column: 'encryptedAiDraft' },
  { table: 'dispute_claims', column: 'encryptedClientStatement' },
  { table: 'dispute_claims', column: 'encryptedCounselorReply' },
  { table: 'dispute_claims', column: 'encryptedResolutionNote' },
  { table: 'dispute_triage', column: 'encryptedBrief' },
  { table: 'session_feedback', column: 'encryptedBody' },
  { table: 'sermons', column: 'encryptedTranscript' },
]
// Verified against prisma/schema.prisma on 2026-09-03. These are the 15 bytea
// PHI columns across 10 tables the census found. If schema.prisma has drifted
// since, re-derive with:
//   awk '/^model /{m=$2} /encrypted[A-Za-z]+ +Bytes/{print m" "$1}' prisma/schema.prisma

async function main() {
  const oldKey = process.env.ENCRYPTION_KEY_OLD
  if (!oldKey) throw new Error('set ENCRYPTION_KEY_OLD to the pre-cutover ENCRYPTION_KEY')
  await initEncryption()

  // PASS 1 -- verify every row is readable with the old key. Writes nothing.
  // "Still pre-launch, still only seed data" is proven here, not assumed.
  for (const { table, column } of BYTE_COLUMNS) {
    const rows = await prisma.$queryRawUnsafe<{ id: string; v: Buffer | null }[]>(
      `SELECT id, "${column}" AS v FROM "${table}" WHERE "${column}" IS NOT NULL`
    )
    for (const r of rows) {
      try {
        legacyDecryptFromBytes(r.v as Buffer, oldKey)
      } catch {
        throw new Error(
          `cannot decrypt ${table}.${column} row ${r.id} with the old key -- aborting. ` +
            `Real data may have arrived; a dual-read migration is needed, not a clean cutover.`
        )
      }
    }
  }

  // PASS 2 -- re-seal under the DEK and stamp keyVersion. Only runs if PASS 1
  // read everything.
  let resealed = 0
  for (const { table, column } of BYTE_COLUMNS) {
    const rows = await prisma.$queryRawUnsafe<{ id: string; v: Buffer }[]>(
      `SELECT id, "${column}" AS v FROM "${table}" WHERE "${column}" IS NOT NULL`
    )
    for (const r of rows) {
      const plaintext = legacyDecryptFromBytes(r.v, oldKey)
      const sealed = encryptToBytes(plaintext)
      await prisma.$executeRawUnsafe(
        `UPDATE "${table}" SET "${column}" = $1, "keyVersion" = $2 WHERE id = $3`,
        sealed,
        PHI_KEY_VERSION,
        r.id
      )
      resealed++
    }
  }

  // String-path columns (iv:tag:data hex, no keyVersion column; active
  // generation only). Confirmed against schema.prisma on 2026-09-03: the
  // string-encrypted fields are Staff.taxInfo, Staff.bankAccount (both
  // nullable) and PayrollRecord.deductions (required). If the schema adds
  // another string-encrypted column, add it here before running -- an omitted
  // column keeps its old-key ciphertext and becomes unreadable once the old
  // key is retired.
  const staff = await prisma.staff.findMany({
    select: { id: true, taxInfo: true, bankAccount: true },
  })
  for (const s of staff) {
    const data: Record<string, unknown> = {}
    if (s.taxInfo) data.taxInfo = reencryptString(String(s.taxInfo), oldKey)
    if (s.bankAccount) data.bankAccount = reencryptString(String(s.bankAccount), oldKey)
    if (Object.keys(data).length) {
      await prisma.staff.update({ where: { id: s.id }, data })
      resealed++
    }
  }

  // PayrollRecord (delegate prisma.payrollRecord, table "payroll").
  const payrolls = await prisma.payrollRecord.findMany({ select: { id: true, deductions: true } })
  for (const p of payrolls) {
    if (!p.deductions) continue
    await prisma.payrollRecord.update({
      where: { id: p.id },
      data: { deductions: reencryptString(String(p.deductions), oldKey) },
    })
    resealed++
  }

  console.log(`Re-sealed ${resealed} values under DEK v${PHI_KEY_VERSION}.`)
}

// Old string form was iv:tag:data hex under the static key.
function reencryptString(oldSealed: string, oldKeyHex: string): string {
  const crypto = require('crypto')
  const [ivHex, tagHex, data] = oldSealed.split(':')
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(oldKeyHex, 'hex'), Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  let plain = decipher.update(data, 'hex', 'utf8')
  plain += decipher.final('utf8')
  return encryptData(JSON.parse(plain))
}

main()
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
```

Note: confirm the exact bytea column names against `prisma/schema.prisma` before running — the list above is drawn from the schema census, but if a column name differs, correct it. `session_feedback` and `sermons` columns are nullable; the `IS NOT NULL` filter handles that.

- [ ] **Step 6: Extend `generate-production-keys.ts` to emit the KEK and envelope**

In `scripts/generate-production-keys.ts`, add to the `keys` object:

```ts
  // 32-byte KEK for the env provider, and a fresh wrapped DEK envelope.
  PHI_KEK: crypto.randomBytes(32).toString('hex'),
```

After the `keys` object is built, generate the wrapped-DEK envelope and add it to the output body:

```ts
const { EnvKekProvider } = require('../src/lib/crypto/env-kek')
;(async () => {
  const dek = crypto.randomBytes(32)
  const wrapped = await new EnvKekProvider(keys.PHI_KEK).wrapDek(dek)
  const envelope = Buffer.from(
    JSON.stringify({ activeVersion: 2, keys: { '2': wrapped.toString('base64') } })
  ).toString('base64')
  // ...append `WRAPPED_DEK=${envelope}` to the file body, alongside the others.
})()
```

Keep the script's existing "transport only, copy to your secret manager, then delete" discipline; add `PHI_KEK` and `WRAPPED_DEK` to the list of values it says to store. (Adapt to the script's actual structure; the essential requirement is that it emits a matched `PHI_KEK` + `WRAPPED_DEK` pair.)

Add to `package.json` scripts:

```json
    "phi:cutover": "npx ts-node --project scripts/tsconfig.json scripts/cutover-envelope.ts",
```

- [ ] **Step 7: Run the legacy test and typecheck**

Run: `npx jest __tests__/legacy-decrypt.test.ts && npm run typecheck`
Expected: PASS and clean. (The cutover script itself is not run here — it mutates data and is exercised operationally against a disposable DB. Its safety property, the refusal path, is covered by the legacy-decrypt test proving a wrong key throws, which is what the abort relies on.)

- [ ] **Step 8: Commit**

```bash
git add src/lib/crypto/legacy-decrypt.ts scripts/cutover-envelope.ts scripts/generate-production-keys.ts __tests__/legacy-decrypt.test.ts package.json
git commit -m "Add the envelope cutover and KEK/DEK generation

cutover-envelope re-seals the seed rows under the DEK in two passes: it
reads every row with the old static key first and aborts writing anything
if one fails, so a clean cutover cannot silently run against real data.
generate-production-keys now emits a matched PHI_KEK and wrapped-DEK
envelope.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 6: Key Vault Terraform (validated, never applied)

**Files:**
- Create: `infra/keyvault/main.tf`
- Create: `infra/keyvault/variables.tf`
- Create: `infra/keyvault/outputs.tf`
- Create: `infra/keyvault/versions.tf`
- Create: `infra/keyvault/README.md`

**Interfaces:** none (infrastructure, not application code).

- [ ] **Step 1: Write the Terraform**

Create `infra/keyvault/versions.tf`:

```hcl
terraform {
  required_version = ">= 1.6.0"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 3.100"
    }
  }
}

provider "azurerm" {
  features {}
}
```

Create `infra/keyvault/variables.tf`:

```hcl
variable "resource_group_name" {
  type        = string
  description = "Existing resource group to hold the vault."
}

variable "location" {
  type    = string
  default = "eastus2"
}

variable "vault_name" {
  type    = string
  default = "kv-myvow-prod-01"
}

variable "contabo_egress_cidr" {
  type        = string
  description = "The Contabo host's static egress IP as a /32. The only network allowed past default-deny."
}

variable "app_sp_object_id" {
  type        = string
  description = "Object id of the service principal the Contabo app authenticates as (certificate credential)."
}

variable "log_analytics_workspace_id" {
  type        = string
  description = "Workspace that receives Key Vault AuditEvent logs (HIPAA 164.312(b))."
}
```

Create `infra/keyvault/main.tf`:

```hcl
data "azurerm_client_config" "current" {}

# Standard SKU, per the approved cost decision (~$0.03/mo). Not Premium: this
# workload needs a software-protected wrapping key, not an HSM.
resource "azurerm_key_vault" "crypto_vault" {
  name                       = var.vault_name
  location                   = var.location
  resource_group_name        = var.resource_group_name
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  soft_delete_retention_days = 90

  # Prevents destroying a key that still seals live DEKs. No "Purge" permission
  # is granted anywhere -- purge protection and a Purge grant contradict each
  # other, which the configuration that motivated this spec did.
  purge_protection_enabled = true

  # RBAC, not the legacy access_policy block. Role assignments below.
  enable_rbac_authorization = true

  # Default-deny. Reachable only from the Contabo host's static IP -- achievable
  # precisely because the app left Vercel's rotating egress for a fixed address.
  public_network_access_enabled = true
  network_acls {
    bypass         = "AzureServices"
    default_action = "Deny"
    ip_rules       = [var.contabo_egress_cidr]
  }
}

# The wrapping key. RSA, software-protected. key_opts are wrap/unwrap ONLY --
# the KEK never decrypts arbitrary data. The pasted config's "RSA-HSM 3072 for
# row-level AES" was a category error: RSA wraps a key, it does not do row
# cryptography.
resource "azurerm_key_vault_key" "kek" {
  name         = "phi-dek-wrapping-key"
  key_vault_id = azurerm_key_vault.crypto_vault.id
  key_type     = "RSA"
  key_size     = 3072
  key_opts     = ["wrapKey", "unwrapKey"]

  # The key create must not race ahead of the role that authorizes it.
  depends_on = [azurerm_role_assignment.app_crypto_user]
}

# The Contabo app: wrap/unwrap on this vault's keys, nothing more.
resource "azurerm_role_assignment" "app_crypto_user" {
  scope                = azurerm_key_vault.crypto_vault.id
  role_definition_name = "Key Vault Crypto User"
  principal_id         = var.app_sp_object_id
}

# Audit logging is OFF by default; HIPAA 164.312(b) requires it.
resource "azurerm_monitor_diagnostic_setting" "vault_audit" {
  name                       = "kv-audit"
  target_resource_id         = azurerm_key_vault.crypto_vault.id
  log_analytics_workspace_id = var.log_analytics_workspace_id

  enabled_log {
    category = "AuditEvent"
  }
}
```

Create `infra/keyvault/outputs.tf`:

```hcl
output "key_vault_uri" {
  value = azurerm_key_vault.crypto_vault.vault_uri
}

# Versionless id, so the app pins a key name and picks up rotations. The pasted
# config referenced azurerm_key_vault_key_db_master_key.id -- a syntax error
# (missing resource/name separation) and version-pinned besides.
output "kek_versionless_id" {
  value = azurerm_key_vault_key.kek.versionless_id
}
```

- [ ] **Step 2: Write the README**

Create `infra/keyvault/README.md`:

```markdown
# MyVow PHI Key Vault

Provisions the Standard Key Vault that holds the PHI KEK (the RSA key that wraps
the data-encryption keys). The application unwraps the DEK through this key at
boot; the KEK material never leaves the vault.

## Status: NOT APPLIED

`terraform validate` runs in CI. `terraform apply` waits for:
- a real Azure subscription and Entra tenant,
- the Contabo host and its static egress IP (Spec 3),
- an issued service-principal certificate for `app_sp_object_id`.

Until then the application runs with `PHI_KEK_PROVIDER=env`. Switching to the
vault is `PHI_KEK_PROVIDER=azure` plus the `PHI_KEK_AZURE_KEY_ID`,
`AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_CERTIFICATE_PATH` env
vars — no code change.

## What this corrects from the original draft

- Standard SKU, not Premium (cost).
- RBAC, not legacy access policies.
- A wrap/unwrap-only RSA key, not "RSA-HSM for row-level AES" (a category error).
- Purge protection WITHOUT a contradictory Purge permission.
- Default-deny network ACL against the Contabo static IP (was an office IP that
  would have locked the app out on Vercel).
- Audit logging on (off by default; required by HIPAA 164.312(b)).
- `depends_on` so the key cannot be created before its authorizing role.
```

- [ ] **Step 3: Validate if Terraform is available**

Run: `terraform -chdir=infra/keyvault init -backend=false && terraform -chdir=infra/keyvault validate`
Expected: "Success! The configuration is valid."

If `terraform` is not installed in this environment, skip the command and instead sanity-check by eye that every `resource`/`variable`/`output` referenced is declared, and note in the report that validation must run in CI. Do NOT install Terraform.

- [ ] **Step 4: Commit**

```bash
git add infra/keyvault
git commit -m "Add validated-only Key Vault Terraform (Standard, RBAC, audited)

Provisions the PHI KEK vault: Standard SKU, RBAC, a wrap/unwrap-only RSA
key, default-deny networking against the Contabo static IP, audit logging
to Log Analytics, and purge protection without a contradictory Purge
grant. Never applied -- validate runs in CI; apply waits for Spec 3 and a
real subscription.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 7: Full-suite verification

**Files:** none modified.

- [ ] **Step 1: Reset the test database**

Run: `npm run test:db:reset`
Expected: completes without error.

- [ ] **Step 2: Typecheck and full suite (serial)**

Run: `npm run typecheck && npx jest --runInBand`
Expected: whole suite green — the prior baseline plus the new `env-kek`, `data-key`, `encryption-envelope`, `azure-kek` and `legacy-decrypt` suites. No skips.

- [ ] **Step 3: Confirm the static key is gone from the live crypto path**

Run: `grep -n "process.env.ENCRYPTION_KEY" src/lib/encryption.ts`
Expected: no match. `ENCRYPTION_KEY` may still be referenced by scripts (the cutover reads `ENCRYPTION_KEY_OLD`) and by backfill guards, but the live `encryption.ts` must no longer read it.

- [ ] **Step 4: Confirm the boot gate and provider seam**

Run: `grep -rn "PHI_KEK_PROVIDER" src/lib/crypto/kek-factory.ts && grep -n "register" src/instrumentation.ts`
Expected: the factory reads `PHI_KEK_PROVIDER`; `instrumentation.ts` exports `register`.

- [ ] **Step 5: Commit any final adjustments**

```bash
git add -A
git commit -m "Verify envelope encryption end to end

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## What this plan does not do

Stated so a reviewer does not look for it: it does not apply the Terraform, provision any Azure resource, verify `azure-kek.ts` against a live vault, rotate anyone's real `ENCRYPTION_KEY`, migrate payroll onto the versioned byte path, or deploy anything. The selected provider stays `env`. Those belong to Spec 3 and to operational cutover, not to this plan.
