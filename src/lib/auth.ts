import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import Auth0Provider from 'next-auth/providers/auth0'
import EmailProvider from 'next-auth/providers/email'
import { PrismaAdapter } from '@auth/prisma-adapter'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { verifyAuthenticationResponse } from '@simplewebauthn/server'
import { getOrigin, getRpId } from '@/lib/webauthn'
import { getIdentity, userHasContactAddress } from '@/lib/identity'
import { setSupabaseSessionCookie, clearSupabaseSessionCookie } from '@/lib/supabase/session-cookie'

const providers: NextAuthOptions['providers'] = [
  CredentialsProvider({
    name: 'credentials',
    credentials: {
      email: { label: 'Email', type: 'email' },
      password: { label: 'Password', type: 'password' },
    },
    async authorize(credentials) {
      if (!credentials?.email || !credentials?.password) return null

      try {
        const user = await prisma.user.findUnique({
          where: { email: credentials.email },
        })

        if (!user || !user.isActive) return null

        const isValid = await bcrypt.compare(credentials.password, user.password ?? '')
        if (!isValid) return null

        // Display name from the sealed identity record, not off User, so this
        // survives the plaintext drop. Falls back to the email's local part if
        // an identity somehow has not been sealed, rather than showing "null
        // null" on the session.
        const identity = await getIdentity(user.id)
        const name = identity
          ? `${identity.firstName} ${identity.lastName}`.trim()
          : user.email.split('@')[0]

        return {
          id: user.id,
          email: user.email,
          name,
          role: user.role,
          image: user.avatar,
        }
      } catch (err) {
        console.error('[auth] credentials authorize failed', err)
        return null
      }
    },
  }),
  CredentialsProvider({
    id: 'passkey',
    name: 'passkey',
    credentials: {
      email: { label: 'Email', type: 'email' },
      response: { label: 'Response', type: 'text' }
    },
    async authorize(credentials, req) {
      if (!credentials?.email || !credentials?.response) return null;

      // Which host the ceremony ran on decides the RP ID and expected origin;
      // the app is served on the main site and on two product subdomains.
      const rpHost =
        (req?.headers?.['x-forwarded-host'] as string | undefined) ??
        (req?.headers?.host as string | undefined) ??
        null;
      const rpProto = (req?.headers?.['x-forwarded-proto'] as string | undefined) ?? null;
      try {
        const user = await prisma.user.findUnique({
          where: { email: credentials.email },
          include: { passkeys: true }
        });
        
        if (!user || !user.isActive || !user.webauthnChallenge) return null;

        const responseJson = JSON.parse(credentials.response);

        const passkey = user.passkeys.find(pk => pk.credentialID === responseJson.id);
        if (!passkey) return null;

        const verification = await verifyAuthenticationResponse({
          response: responseJson,
          expectedChallenge: user.webauthnChallenge,
          expectedOrigin: getOrigin(rpHost, rpProto),
          expectedRPID: getRpId(rpHost),
          credential: {
            id: passkey.credentialID, // ID expects string Base64URL in v13, but isoBase64URL might be buffer
            publicKey: new Uint8Array(passkey.publicKey),
            counter: Number(passkey.counter),
            transports: passkey.transports ? JSON.parse(passkey.transports) : undefined
          }
        });

        if (verification.verified) {
          // Burn the challenge and record that the passkey factor is satisfied.
          await prisma.user.update({
            where: { id: user.id },
            data: { webauthnChallenge: null, passkeyVerifiedAt: new Date() }
          });
          
          return {
            id: user.id,
            email: user.email,
            name: `${user.firstName} ${user.lastName}`,
            role: user.role,
            image: user.avatar,
          };
        }
        return null;
      } catch (err) {
        console.error('[auth] passkey authorize failed', err);
        return null;
      }
    }
  })
]

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  providers.push(
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    })
  )
}

// Enterprise SSO for churches, practices and ministries, through Auth0.
//
// Auth0 is the OIDC provider MyVow talks to; the federation to Microsoft Entra
// ID (Azure AD) is configured as an enterprise connection in the Auth0 tenant,
// not here -- so one provider covers Entra today and any other IdP an
// organisation brings, without a code change. Env-gated exactly like Google:
// with the three variables unset, no SSO button is offered and nothing breaks.
//
// SECURITY: an SSO sign-in produces an ordinary session, NOT a stepped-up one.
// `passkeyVerified` is set only when the sign-in itself was the passkey
// ceremony (see the jwt callback), so an SSO user still has to satisfy the
// passkey second factor before reaching anything that touches PHI, the same as
// a password sign-in. SSO authenticates who they are; it does not stand in for
// the second factor the PHI routes require.
if (
  process.env.AUTH0_CLIENT_ID &&
  process.env.AUTH0_CLIENT_SECRET &&
  process.env.AUTH0_ISSUER
) {
  providers.push(
    Auth0Provider({
      clientId: process.env.AUTH0_CLIENT_ID,
      clientSecret: process.env.AUTH0_CLIENT_SECRET,
      issuer: process.env.AUTH0_ISSUER,
    })
  )
}

if (process.env.EMAIL_SERVER) {
  providers.push(
    EmailProvider({
      server: process.env.EMAIL_SERVER,
      from: process.env.EMAIL_FROM,
    })
  )
}

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as any,
  // HIPAA 164.312(a)(2)(iii) (automatic logoff) is an *addressable*
  // specification: assess it, then either implement it or document why not.
  // It was neither -- no maxAge meant NextAuth's 30-day default with no idle
  // expiry at all, on sessions that reach PHI. Twelve hours covers a normal
  // day of use; updateAge slides the window on activity, so an active user is
  // never signed out mid-conversation. The rationale is recorded in
  // docs/PRE-LAUNCH-CHECKLIST.md.
  session: { strategy: 'jwt', maxAge: 12 * 60 * 60, updateAge: 60 * 60 },
  pages: {
    signIn: '/auth/c/login',
    error: '/auth/c/login',
    verifyRequest: '/verify-email',
  },
  providers,
  callbacks: {
    async jwt({ token, user, account, trigger }) {
      if (user) {
        token.role = (user as any).role
        token.id = user.id
        // When the sign-in *was* the passkey ceremony, the second factor is
        // already satisfied. Password sign-ins start unverified.
        token.passkeyVerified = account?.provider === 'passkey'
        token.loginAt = Date.now()
        // Whether a sealed contact address is on file. The gate in middleware
        // sends a member without one to their profile to add it. A presence
        // check only -- the address itself is never put on the token. Wrapped
        // so a failure here cannot break sign-in: on error it defaults to false
        // (the member is sent to confirm their address, which is harmless if
        // they already have one), and the `update` refresh re-checks.
        try {
          token.hasContactAddress = await userHasContactAddress(user.id as string)
        } catch (err) {
          console.error('[auth] contact-address presence check failed at sign-in', err)
          token.hasContactAddress = false
        }

        // Slice 8: Supabase Auth becomes authoritative the moment the passkey
        // factor is satisfied -- mint a Supabase-compatible session JWT
        // (sub = User.id, app_role = our Role) and set it via @supabase/ssr
        // cookies, alongside (never instead of) this next-auth session. A
        // password sign-in that has not yet completed the passkey step-up
        // does not get one yet; the `update` branch below mints it the
        // moment that step-up completes. No-op with no Supabase env
        // configured, and never allowed to fail the sign-in itself.
        if (token.passkeyVerified) {
          await setSupabaseSessionCookie({
            userId: user.id as string,
            role: (user as any).role,
            passkeyVerified: true,
            hasContactAddress: Boolean(token.hasContactAddress),
          })
        }
      }

      // A client asking for a refresh (useSession().update()) can request the
      // step-up upgrade, but it is only granted if the database says the
      // passkey ceremony completed *after* this session began. The browser
      // cannot fake that.
      if (trigger === 'update' && token.id && !token.passkeyVerified) {
        const record = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { passkeyVerifiedAt: true },
        })
        const verifiedAt = record?.passkeyVerifiedAt?.getTime() ?? 0
        const loginAt = (token.loginAt as number) ?? 0
        if (verifiedAt > 0 && verifiedAt >= loginAt) {
          token.passkeyVerified = true
          // The step-up that just completed is exactly "on passkey success"
          // for a session that started as password-only -- mint the Supabase
          // session now, same as the fresh-sign-in branch above.
          await setSupabaseSessionCookie({
            userId: token.id as string,
            role: token.role as string,
            passkeyVerified: true,
            hasContactAddress: Boolean(token.hasContactAddress),
          })
        }
      }

      // Re-checked on a refresh so the gate lifts the moment a member saves
      // their address (the form calls useSession().update()). Only ever flips
      // false -> true; nothing here re-hides an address already on file.
      if (trigger === 'update' && token.id && !token.hasContactAddress) {
        try {
          token.hasContactAddress = await userHasContactAddress(token.id as string)
        } catch (err) {
          console.error('[auth] contact-address presence check failed on refresh', err)
        }
      }

      return token
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).role = token.role
        ;(session.user as any).id = token.id
        ;(session.user as any).passkeyVerified = Boolean(token.passkeyVerified)
        ;(session.user as any).hasContactAddress = Boolean(token.hasContactAddress)
      }
      return session
    },
  },
  events: {
    // Sign-out clears next-auth's own cookie already; this clears the
    // Supabase session cookie alongside it so the two never diverge (a
    // stale Supabase session outliving a signed-out next-auth session would
    // be a real, if narrow, RLS exposure). No-op with no Supabase env
    // configured; never allowed to fail the sign-out itself.
    async signOut() {
      await clearSupabaseSessionCookie()
    },
  },
}

/**
 * Whether enterprise SSO (Auth0/Entra ID) is configured.
 *
 * Read on the server and passed to the login form, so the SSO button appears
 * only when a sign-in through it would actually work. Mirrors the env gate on
 * the Auth0 provider above.
 */
export function isSsoEnabled(): boolean {
  return Boolean(
    process.env.AUTH0_CLIENT_ID && process.env.AUTH0_CLIENT_SECRET && process.env.AUTH0_ISSUER
  )
}
