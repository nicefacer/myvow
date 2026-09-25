import { encryptToBytes, decryptFromBytes } from '@/lib/encryption'

/**
 * Payroll PII is JSON (tax tables, a bank-account string, a deductions map),
 * so it needs a JSON layer over the byte crypto. Stating that once here keeps
 * every route from hand-rolling encryptToBytes(JSON.stringify(...)) and getting
 * the parse side subtly wrong.
 *
 * Both functions ride the envelope DEK, so a future KEK/DEK rotation re-seals
 * payroll along with the rest of the platform's PHI. They throw before
 * initEncryption() has run, so callers inherit the boot gate.
 */

/** Seals a JSON-serialisable value under the active DEK. */
export function sealJson(value: unknown): Buffer {
  return encryptToBytes(JSON.stringify(value))
}

/** Opens a buffer produced by sealJson. Throws if the tag does not verify. */
export function openJson<T>(sealed: Buffer): T {
  return JSON.parse(decryptFromBytes(sealed)) as T
}
