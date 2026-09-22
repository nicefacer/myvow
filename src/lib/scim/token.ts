/**
 * SCIM bearer tokens: minting, hashing, and authenticating a request to one
 * church.
 *
 * A token is a 32-byte random secret shown once at creation. Only its SHA-256
 * is stored, so a database read never yields a usable credential. Authenticating
 * hashes the presented bearer and looks it up; a match resolves to exactly one
 * churchId, which is the tenant boundary -- one organisation's IdP can never
 * provision into another's roster, because the token it holds maps to one
 * church and nothing in the request can change that.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import crypto from 'crypto'
import { prisma } from '@/lib/prisma'

/** The prefix a MyVow SCIM token carries, so it is recognisable in a config screen. */
const TOKEN_PREFIX = 'myvow_scim_'

/** A fresh token secret. Shown once; only its hash is stored. */
export function mintScimTokenSecret(): string {
  return TOKEN_PREFIX + crypto.randomBytes(32).toString('hex')
}

/** SHA-256 hex of a token secret, as stored in ScimToken.tokenHash. */
export function hashScimToken(secret: string): string {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex')
}

/** Pulls the bearer value out of an Authorization header, or null. */
export function bearerFrom(headers: Headers): string | null {
  const raw = headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim())
  return match ? match[1].trim() : null
}

export interface ScimAuth {
  churchId: string
  tokenId: string
}

/**
 * Authenticates a SCIM request to a church, or returns null.
 *
 * Compares by stored hash and requires the token to be un-revoked. Records
 * lastUsedAt on success, so a token that stopped being used is visible; the
 * update is best-effort and never blocks the request. Returns null for a
 * missing, malformed, unknown or revoked token -- the caller turns that into a
 * single 401, so a probe learns nothing about which tokens exist.
 */
export async function authenticateScim(headers: Headers): Promise<ScimAuth | null> {
  const secret = bearerFrom(headers)
  if (!secret) return null

  const token = await prisma.scimToken.findUnique({
    where: { tokenHash: hashScimToken(secret) },
    select: { id: true, churchId: true, revokedAt: true },
  })
  if (!token || token.revokedAt) return null

  prisma.scimToken
    .update({ where: { id: token.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {})

  return { churchId: token.churchId, tokenId: token.id }
}

export interface MintedToken {
  id: string
  /** The plaintext secret. Returned once, never stored, never shown again. */
  secret: string
  label: string
}

/** Creates a SCIM token for a church and returns the one-time secret. */
export async function createScimToken(
  churchId: string,
  label: string,
  createdByUserId?: string
): Promise<MintedToken> {
  const secret = mintScimTokenSecret()
  const row = await prisma.scimToken.create({
    data: { churchId, label, tokenHash: hashScimToken(secret), createdByUserId },
    select: { id: true, label: true },
  })
  return { id: row.id, secret, label: row.label }
}
