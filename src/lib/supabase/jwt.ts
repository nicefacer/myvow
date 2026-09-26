/**
 * Minimal HS256 JWT mint/verify for the Supabase-compatible session token.
 *
 * Deliberately dependency-free (Web Crypto's `crypto.subtle`, available in
 * both the Node.js and the Edge runtime) rather than pulling in `jose`: the
 * token shape this app needs is small and fixed (a handful of claims, one
 * algorithm), and Web Crypto lets `src/middleware.ts` verify it without a
 * Node-only API. This is NOT a general-purpose JWT library -- it mints and
 * verifies exactly the claim shape Supabase's Postgres role/RLS machinery
 * expects (`sub`, `role`, plus our own `app_role` and a couple of session-
 * parity claims), nothing else.
 *
 * Guarded like everything else in src/lib/supabase: with no
 * `SUPABASE_JWT_SECRET` configured, mint returns null and verify returns
 * null, so every caller degrades to "no Supabase session" (see
 * src/lib/session.ts getSessionUser) rather than throwing.
 */
import { supabaseJwtSecret } from './env'

export interface SupabaseSessionClaims {
  /** Our `User.id` (cuid). See the spec's O2 decision and the RLS migration's
   * note on why policies read this claim directly rather than via Supabase's
   * own `auth.uid()` (which casts to `uuid` -- our ids are cuids, not uuids). */
  sub: string
  /** Always 'authenticated' for a signed-in user; Supabase's own convention. */
  role: 'authenticated'
  /** Our app Role (MEMBER, COACH, STAFF, ...), mirrored so RLS and
   * middleware can read it without a DB round trip. */
  app_role: string
  /** Session-parity claims so an edge-safe read of this token alone can
   * reproduce the checks middleware.ts already does off the next-auth JWT,
   * without a database call. */
  passkey_verified: boolean
  has_contact_address: boolean
  aud: 'authenticated'
  iat: number
  exp: number
}

const ALG = 'HS256'
const TEXT_ENCODER = new TextEncoder()

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64urlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function encodeJson(value: unknown): string {
  return base64url(TEXT_ENCODER.encode(JSON.stringify(value)))
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    TEXT_ENCODER.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

/** Default lifetime: matches next-auth's own session maxAge (see src/lib/auth.ts). */
export const SUPABASE_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60

export interface MintSupabaseJwtInput {
  userId: string
  role: string
  passkeyVerified: boolean
  hasContactAddress: boolean
  maxAgeSeconds?: number
  now?: () => number
}

/**
 * Mints a Supabase-compatible session JWT, or null when
 * `SUPABASE_JWT_SECRET` is not configured -- callers must treat null as "skip
 * the Supabase session for now", never as an error, so a deploy with no
 * Supabase secrets behaves exactly as it did before this slice.
 */
export async function mintSupabaseJwt(input: MintSupabaseJwtInput): Promise<string | null> {
  const secret = supabaseJwtSecret()
  if (!secret) return null

  const now = Math.floor((input.now?.() ?? Date.now()) / 1000)
  const maxAge = input.maxAgeSeconds ?? SUPABASE_SESSION_MAX_AGE_SECONDS
  const claims: SupabaseSessionClaims = {
    sub: input.userId,
    role: 'authenticated',
    app_role: input.role,
    passkey_verified: input.passkeyVerified,
    has_contact_address: input.hasContactAddress,
    aud: 'authenticated',
    iat: now,
    exp: now + maxAge,
  }
  const header = { alg: ALG, typ: 'JWT' }
  const data = `${encodeJson(header)}.${encodeJson(claims)}`
  const key = await hmacKey(secret)
  const sig = await crypto.subtle.sign('HMAC', key, TEXT_ENCODER.encode(data))
  return `${data}.${base64url(new Uint8Array(sig))}`
}

/**
 * Verifies a Supabase-compatible session JWT minted by `mintSupabaseJwt`.
 * Returns null (never throws) for a missing secret, malformed token, bad
 * signature, or expired token -- every one of those means "no session",
 * exactly like an absent cookie.
 */
export async function verifySupabaseJwt(token: string | undefined | null): Promise<
  SupabaseSessionClaims | null
> {
  const secret = supabaseJwtSecret()
  if (!secret || !token) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [headerPart, payloadPart, sigPart] = parts
  try {
    const key = await hmacKey(secret)
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      base64urlToBytes(sigPart) as unknown as BufferSource,
      TEXT_ENCODER.encode(`${headerPart}.${payloadPart}`) as unknown as BufferSource
    )
    if (!valid) return null
    const payload = JSON.parse(
      new TextDecoder().decode(base64urlToBytes(payloadPart))
    ) as SupabaseSessionClaims
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return null
    }
    if (!payload.sub || payload.role !== 'authenticated') return null
    return payload
  } catch {
    // Malformed base64, bad JSON, wrong key -- all "not a valid session".
    return null
  }
}
