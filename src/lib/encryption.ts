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