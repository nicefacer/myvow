import { createClient } from '@supabase/supabase-js'
import { supabaseServiceEnv } from './env'

/**
 * The elevated (service_role) Supabase client -- bypasses RLS/Storage
 * policies entirely, exactly like `prismaElevated` bypasses Postgres RLS.
 * Used deliberately, for system/service paths only: the storage pipeline
 * (src/lib/storage/blob.ts), backfills, and the Azure->Supabase blob
 * migration script. Never used to act on a single request's behalf, and
 * never exposed to a route handler that forwards arbitrary caller input
 * straight into it.
 *
 * Guarded: returns null when SUPABASE_SERVICE_ROLE_KEY (or the public URL/
 * key) is not configured, so storage code can fall back cleanly (see
 * blobConfigured()) rather than throwing at import time.
 */
let cached: ReturnType<typeof createClient> | null = null
let cachedFor: string | null = null

export function getSupabaseAdminClient() {
  const env = supabaseServiceEnv()
  if (!env) return null
  const signature = `${env.url}:${env.serviceRoleKey}`
  if (!cached || cachedFor !== signature) {
    cached = createClient(env.url, env.serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    cachedFor = signature
  }
  return cached
}
