import crypto from 'crypto'
import { activeDek, activeVersion, dekForVersion, ensureInitialized } from '@/lib/crypto/data-key'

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
  // Populates the DEK cache on first use when the boot hook has not reached this
  // module graph (see data-key.ts). Throws for a provider that cannot init
  // synchronously, preserving the original boot-time contract there.
  ensureInitialized()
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

/**
 * Deterministic lookup key for an encrypted column (users_phi.emailHmac).
 *
 * AES-GCM ciphertext is randomised, so `WHERE encryptedEmailAddress = ?` can
 * never match and a UNIQUE constraint over it would never fire. This gives one
 * stable value per input to search and constrain on.
 *
 * Peppered with BLIND_INDEX_KEY, held separately from ENCRYPTION_KEY: whoever
 * can compute these can confirm a guessed email is present, but cannot decrypt
 * anything, and vice versa.
 */
export function blindIndex(value: string): string {
  const pepper = process.env.BLIND_INDEX_KEY
  if (!pepper) throw new Error('BLIND_INDEX_KEY is not set; refusing to write an unpeppered blind index')
  return crypto.createHmac('sha256', Buffer.from(pepper, 'hex'))
    .update(value.trim().toLowerCase())
    .digest('hex')
}