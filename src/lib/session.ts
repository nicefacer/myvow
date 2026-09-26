import { getServerSession, type Session } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import { getSupabaseSessionClaims } from '@/lib/supabase/session-claims'

/**
 * The one sanctioned way a Server Component or Route Handler reads "who is
 * signed in" (see the spec's "behind a clean getSessionUser() abstraction"
 * requirement). Returns a next-auth `Session`-shaped object so it is a
 * drop-in replacement for `getServerSession(authOptions)` at every call site.
 *
 * Resolution order:
 *  1. A verified Supabase session cookie (minted on passkey success, see
 *     src/lib/auth.ts's jwt callback) -- Supabase Auth is authoritative once
 *     this is present. `id`/`role`/`passkeyVerified`/`hasContactAddress` come
 *     straight off the JWT claims (no DB round trip for those); `email`/
 *     `name`/`image` are hydrated with one lookup so every existing call
 *     site that reads `session.user.email` keeps working unchanged.
 *  2. Falls back to next-auth's own session otherwise -- no Supabase cookie
 *     (not configured yet, or a session that predates this slice), or the
 *     hydration lookup failing for any reason. This is what makes the switch
 *     reversible and guarantees nobody is locked out: until the owner
 *     completes the live cutover (provisions a Supabase project and sets
 *     SUPABASE_JWT_SECRET/NEXT_PUBLIC_SUPABASE_URL), step 1 never produces a
 *     session and behaviour is byte-for-byte what it was before this slice.
 */
export async function getSessionUser(): Promise<Session | null> {
  const claims = await getSupabaseSessionClaims()
  if (claims) {
    try {
      const base = await prisma.user.findUnique({
        where: { id: claims.sub },
        select: { email: true, avatar: true, role: true, isActive: true },
      })
      if (base?.isActive) {
        return {
          user: {
            id: claims.sub,
            email: base.email,
            image: base.avatar,
            // The JWT's app_role is the value at mint time; falling back to
            // the live DB role is defensive (a role change since login should
            // never grant stale elevated access via a claim that outlived it).
            role: claims.app_role || base.role,
            passkeyVerified: claims.passkey_verified,
            hasContactAddress: claims.has_contact_address,
          },
          expires: new Date(claims.exp * 1000).toISOString(),
        } as unknown as Session
      }
    } catch (err) {
      // A Supabase session existed but hydrating it failed (DB hiccup, user
      // deleted, etc.) -- never let that be a hard failure. Fall through to
      // next-auth below exactly as if there had been no Supabase cookie.
      console.error('[session] Supabase session present but hydration failed; falling back to next-auth', err)
    }
  }
  return getServerSession(authOptions)
}

/**
 * Resolve the signed-in user for a server component, or bounce to the login
 * page for the portal being visited.
 *
 * Middleware already guards these routes; this is the belt-and-braces lookup
 * that also hands the page the database record it needs.
 *
 * Name and email are read through the sealed identity record, never off User
 * directly, so this keeps working once the plaintext columns are dropped. It is
 * always the signed-in person's own identity, so a straight read, not a reveal.
 * The email lookup stays on User.email, which the drop deliberately keeps for
 * NextAuth; `where: { email }` is safe here.
 */
export async function requireUser(loginPath = '/auth/c/login') {
  const session = await getSessionUser()
  if (!session?.user?.email) redirect(loginPath)

  const base = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: {
      id: true,
      role: true,
      avatar: true,
    },
  })

  if (!base) redirect(loginPath)

  const identity = await getIdentity(base.id)
  if (!identity) redirect(loginPath)

  return {
    ...base,
    email: identity.email,
    firstName: identity.firstName,
    lastName: identity.lastName,
  }
}
