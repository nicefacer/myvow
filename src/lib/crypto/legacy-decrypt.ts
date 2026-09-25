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
