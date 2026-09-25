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
  /**
   * Synchronous unwrap, for providers whose key material is already in process
   * (the env KEK). Optional: a provider that must make a network round trip
   * (Azure Key Vault) does not implement it, and callers fall back to the async
   * `unwrapDek`. Its presence is what lets the row-crypto layer lazily
   * self-initialise from a synchronous call site (see data-key.ts).
   */
  unwrapDekSync?(wrapped: Buffer): Buffer
  /** Identifies which KEK this is, for logs and the envelope. Never key material. */
  readonly keyId: string
}
