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
