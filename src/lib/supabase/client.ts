'use client'

/**
 * Browser-side Supabase client. Guarded: returns null with no
 * NEXT_PUBLIC_SUPABASE_* env vars, so any component that calls this keeps
 * working (minus the Supabase-specific feature) in every environment before
 * the owner's live cutover.
 */
import { createBrowserClient } from '@supabase/ssr'
import { supabasePublicEnv } from './env'

let cached: ReturnType<typeof createBrowserClient> | null = null

export function getSupabaseBrowserClient() {
  const env = supabasePublicEnv()
  if (!env) return null
  if (!cached) {
    cached = createBrowserClient(env.url, env.publishableKey)
  }
  return cached
}
