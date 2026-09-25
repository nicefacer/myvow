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
    return this.unwrapDekSync(wrapped)
  }

  /**
   * The unwrap is pure in-process AES-GCM, so it is offered synchronously as
   * well. data-key.ts uses this to rebuild its cache from a sync crypto call
   * when boot-time init has not reached the current module graph.
   */
  unwrapDekSync(wrapped: Buffer): Buffer {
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
