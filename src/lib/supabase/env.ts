/**
 * Supabase configuration, read once and guarded.
 *
 * Slice 8 (docs/superpowers/specs/2026-09-25-slice-8-supabase-migration.md) adds
 * Supabase as an additional identity/session/storage backend ALONGSIDE the
 * existing next-auth + Azure Blob stack. Nothing in this file, or in anything
 * that reads it, may assume a Supabase project actually exists: every helper
 * here degrades to "not configured" when the env vars are absent (dev, CI, and
 * every environment until the owner's live cutover), so the app builds, type-
 * checks and runs exactly as before with zero Supabase secrets present.
 *
 * Server secrets are never NEXT_PUBLIC_; only the URL and the publishable
 * (anon) key are, because those two are safe to ship to the browser. See the
 * "Env vars" section of the spec for the full list and how each is used.
 */

export interface SupabasePublicEnv {
  url: string
  publishableKey: string
}

export function supabasePublicEnv(
  env: NodeJS.ProcessEnv = process.env
): SupabasePublicEnv | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL
  const publishableKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url || !publishableKey) return null
  return { url, publishableKey }
}

export function isSupabaseConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return supabasePublicEnv(env) !== null
}

export interface SupabaseServiceEnv extends SupabasePublicEnv {
  serviceRoleKey: string
}

/**
 * The elevated (service_role) configuration, for system/service paths only
 * (storage plumbing, backfills, admin tooling) -- never used to act on a
 * single request's behalf. Mirrors the Prisma `prismaElevated` convention:
 * used deliberately, never by default.
 */
export function supabaseServiceEnv(
  env: NodeJS.ProcessEnv = process.env
): SupabaseServiceEnv | null {
  const pub = supabasePublicEnv(env)
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY
  if (!pub || !serviceRoleKey) return null
  return { ...pub, serviceRoleKey }
}

/** The secret used to mint/verify the Supabase-compatible session JWT. */
export function supabaseJwtSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.SUPABASE_JWT_SECRET || null
}

/** Storage bucket names, with the layout the spec recommends as defaults. */
export function supabaseStorageBuckets(env: NodeJS.ProcessEnv = process.env) {
  return {
    publicAssets: env.SUPABASE_STORAGE_BUCKET_PUBLIC || 'public-assets',
    userFiles: env.SUPABASE_STORAGE_BUCKET_USER_FILES || 'user-files',
    payslips: env.SUPABASE_STORAGE_BUCKET_PAYSLIPS || 'payslips',
    sermons: env.SUPABASE_STORAGE_BUCKET_SERMONS || 'sermons',
  }
}
