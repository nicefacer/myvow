import { getSupabaseServerClient } from './server'
import { verifySupabaseJwt, type SupabaseSessionClaims } from './jwt'
import { isSupabaseConfigured } from './env'

/**
 * Reads and verifies the Supabase session for the current request in a
 * Route Handler or Server Component (Node context; for middleware/edge use
 * src/lib/supabase/middleware.ts's getSupabaseEdgeClaims instead).
 *
 * Verification is entirely local (Web Crypto HMAC against
 * SUPABASE_JWT_SECRET, see ./jwt) -- no network round trip to Supabase's
 * Auth server, so this never hangs or fails open/closed based on Supabase's
 * availability. `supabase.auth.getSession()` itself only reads the cookie
 * storage we handed it; it does not call the network.
 *
 * Returns null (never throws) for: Supabase not configured, no cookie, or
 * an invalid/expired token -- every one of those means "fall back to
 * next-auth" to the caller (src/lib/session.ts getSessionUser).
 */
export async function getSupabaseSessionClaims(): Promise<SupabaseSessionClaims | null> {
  if (!isSupabaseConfigured()) return null
  try {
    const supabase = await getSupabaseServerClient()
    if (!supabase) return null
    const { data } = await supabase.auth.getSession()
    return await verifySupabaseJwt(data.session?.access_token)
  } catch {
    return null
  }
}
