import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { supabasePublicEnv } from './env'

/**
 * Server-side Supabase client for Route Handlers and Server Components,
 * bound to the request's cookies via `next/headers`.
 *
 * Guarded: returns null when NEXT_PUBLIC_SUPABASE_* are not configured, so
 * every caller must handle "no Supabase" as a normal case, not an error --
 * see src/lib/session.ts getSessionUser, which is the only place most code
 * should need to reach for a signed-in user at all.
 *
 * `setAll` is wrapped in try/catch because a Server Component cannot set
 * cookies (only Route Handlers, Server Actions and Middleware can); calling
 * this from a Server Component to only *read* the session is fine, and the
 * no-op swallow matches the pattern Supabase's own Next.js docs recommend.
 */
export async function getSupabaseServerClient() {
  const env = supabasePublicEnv()
  if (!env) return null

  const cookieStore = await cookies()
  return createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options)
          }
        } catch {
          // Called from a Server Component render -- no response to attach
          // cookies to. Harmless as long as a Route Handler/middleware
          // refreshes the session on the next request that can set cookies.
        }
      },
    },
  })
}
