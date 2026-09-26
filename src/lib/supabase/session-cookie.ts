import { getSupabaseServerClient } from './server'
import { mintSupabaseJwt, SUPABASE_SESSION_MAX_AGE_SECONDS } from './jwt'
import { isSupabaseConfigured } from './env'

export interface SetSupabaseSessionInput {
  userId: string
  role: string
  passkeyVerified: boolean
  hasContactAddress: boolean
}

/**
 * Mints the Supabase session JWT and sets it as the Supabase session cookie
 * via @supabase/ssr, so Supabase Auth becomes authoritative for this
 * request's identity (per the spec: "on success, ... the server establishes
 * a Supabase session").
 *
 * Called from the next-auth `jwt` callback (src/lib/auth.ts) the moment the
 * passkey ceremony verifies -- the same place next-auth already stamps
 * `token.passkeyVerified`. A Route Handler executing the NextAuth callback
 * flow can set outgoing cookies via `next/headers` `cookies()`, which is what
 * getSupabaseServerClient's cookie adapter uses.
 *
 * CAUTION (owner cutover checklist): `auth.setSession` is called with our own
 * self-minted JWT as BOTH the access and refresh token -- there is no real
 * Supabase refresh token because this identity never goes through GoTrue's
 * own sign-up/token endpoint (see the spec's O2: Supabase id == User.id).
 * supabase-js does not hit the network for `setSession` itself (it decodes
 * the JWT locally and persists it), but this exact call has not been
 * exercised against a live Supabase project -- verify it as part of the
 * cutover runbook's step 6.
 *
 * Never throws: every failure (no Supabase env configured, mint returns
 * null, the client call itself fails) is caught and logged once, and the
 * caller proceeds on next-auth alone -- this must never be able to block a
 * sign-in.
 */
export async function setSupabaseSessionCookie(input: SetSupabaseSessionInput): Promise<void> {
  if (!isSupabaseConfigured()) return
  try {
    const jwt = await mintSupabaseJwt({
      userId: input.userId,
      role: input.role,
      passkeyVerified: input.passkeyVerified,
      hasContactAddress: input.hasContactAddress,
    })
    if (!jwt) return

    const supabase = await getSupabaseServerClient()
    if (!supabase) return

    await supabase.auth.setSession({
      access_token: jwt,
      refresh_token: jwt,
    })
  } catch (err) {
    console.error('[supabase] failed to mint/set the session cookie (continuing on next-auth alone)', err)
  }
}

/** Clears the Supabase session cookie on sign-out. Never throws. */
export async function clearSupabaseSessionCookie(): Promise<void> {
  if (!isSupabaseConfigured()) return
  try {
    const supabase = await getSupabaseServerClient()
    if (!supabase) return
    await supabase.auth.signOut()
  } catch (err) {
    console.error('[supabase] failed to clear the session cookie', err)
  }
}

export { SUPABASE_SESSION_MAX_AGE_SECONDS }
