import { createServerClient } from '@supabase/ssr'
import type { NextRequest } from 'next/server'
import { supabasePublicEnv } from './env'
import { verifySupabaseJwt, type SupabaseSessionClaims } from './jwt'

/**
 * Edge-safe (middleware) read of the Supabase session cookie.
 *
 * Read-only: `setAll` is a no-op because src/middleware.ts only needs to
 * decide whether a request is authenticated/authorized, not refresh the
 * session -- a Route Handler or Server Component read (src/lib/session.ts
 * getSessionUser) is what keeps the cookie fresh.
 *
 * Guarded: returns null when Supabase env is not configured, or when there
 * is no valid session cookie -- callers must fall back to the next-auth edge
 * token (`getToken`) exactly as before this slice.
 */
export async function getSupabaseEdgeClaims(
  request: NextRequest
): Promise<SupabaseSessionClaims | null> {
  const env = supabasePublicEnv()
  if (!env) return null

  const supabase = createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll() {
        // No-op: see module doc above.
      },
    },
  })

  try {
    const { data } = await supabase.auth.getSession()
    return verifySupabaseJwt(data.session?.access_token)
  } catch {
    return null
  }
}
