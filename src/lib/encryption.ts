import crypto from 'crypto'

const ALGORITHM = 'aes-256-gcm'
const KEY = Buffer.from(process.env.ENCRYPTION_KEY || '', 'hex')
const IV_LENGTH = 12
const TAG_LENGTH = 16

export function encryptData(plaintext: any): string {
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv)
  
  const json = JSON.stringify(plaintext)
  let encrypted = cipher.update(json, 'utf8', 'hex')
  encrypted += cipher.final('hex')
  const authTag = cipher.getAuthTag()
  
  // Combine IV + tag + encrypted data
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`
}

export function decryptData(encryptedData: string): any {
  try {
    const parts = encryptedData.split(':')
    if (parts.length !== 3) throw new Error('Invalid encrypted data format')
    
    const [ivHex, tagHex, encrypted] = parts
    const iv = Buffer.from(ivHex, 'hex')
    const authTag = Buffer.from(tagHex, 'hex')
    
    const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv)
    decipher.setAuthTag(authTag)
    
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
// PHI column helpers (users_phi)
//
// The identity table stores ciphertext in `bytea` rather than the `iv:tag:data`
// text form above, so Postgres never holds a printable copy of the value.
// ---------------------------------------------------------------------------

/** Current key generation. Written to `keyVersion` so keys can rotate. */
export const PHI_KEY_VERSION = 1

/** Seals a string into an AES-256-GCM buffer laid out as iv | tag | ciphertext. */
export function encryptToBytes(plaintext: string): Buffer {
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext])
}

/** Opens a buffer produced by encryptToBytes. Throws if the tag does not verify. */
export function decryptFromBytes(sealed: Buffer): string {
  if (sealed.length < IV_LENGTH + TAG_LENGTH) throw new Error('Sealed value is truncated')
  const iv = sealed.subarray(0, IV_LENGTH)
  const authTag = sealed.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH)
  const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([
    decipher.update(sealed.subarray(IV_LENGTH + TAG_LENGTH)),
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