import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import Auth0Provider from 'next-auth/providers/auth0'
import EmailProvider from 'next-auth/providers/email'
import { PrismaAdapter } from '@auth/prisma-adapter'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { getIdentity, userHasContactAddress } from '@/lib/identity'
import { SERVICE_UNAVAILABLE } from '@/lib/auth-errors'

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
        // A failure HERE is not a refusal, and must not be reported as one.
        //
        // Returning null would send NextAuth's CredentialsSignin, which the
        // login form renders as "That email and password combination was not
        // recognised" -- so an unreachable database told members their
        // password was wrong, and an outage was debugged as an auth bug.
        //
        // Every genuine authentication failure above returns null and still
        // does; this path is only reached when something broke. Throwing puts
        // SERVICE_UNAVAILABLE on the wire instead (see @/lib/auth-errors), and
        // the token is thrown rather than `err` because the real message can
        // name the database host and this one reaches the browser. Sign-in
        // still fails closed either way.
        console.error('[auth] credentials authorize failed', err)
        throw new Error(SERVICE_UNAVAILABLE)
      }
    },
  }),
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
// `loginVerified` is never set by a sign-in itself (see the jwt callback), so
// an SSO user still has to satisfy the code second factor before reaching
// anything that touches PHI, the same as a password sign-in. SSO authenticates
// who they are; it does not stand in for the second factor the PHI routes
// require.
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
  // Written down rather than inherited.
  //
  // These four options are what makes the session cookie a credential and not
  // just a string the page can read: httpOnly keeps it out of reach of any
  // script (so an XSS cannot exfiltrate a session), sameSite: 'lax' is the
  // first line against cross-site requests that ride a member's cookie, and
  // secure stops it ever crossing plain http off localhost.
  //
  // Every one of them was already NextAuth's default, which is exactly the
  // problem: the whole of this app's CSRF protection rested on a default of a
  // dependency, asserted nowhere, so a minor-version change to that default
  // or anyone adding a `cookies:` block for an unrelated reason would have
  // removed it silently. Stating them makes the policy ours, pins it against
  // an upgrade, and gives __tests__/endpoint-authorization.test.ts something
  // to assert. The Origin check in src/middleware.ts is the second line and
  // does not depend on any of this.
  //
  // sameSite is 'lax' and not 'strict' on purpose: 'strict' withholds the
  // cookie on a top-level navigation that arrives from another site, which
  // would sign a member out of the page they land on from an email link --
  // every verification, invite and password-reset mail this app sends. 'lax'
  // withholds it on exactly the thing an attacker controls, a cross-site
  // POST, and sends it on a plain GET the member clicked.
  //
  // The cookie NAME is NextAuth's own (`__Secure-` prefixed in production),
  // and is left to NextAuth to choose so the prefix and the secure flag
  // cannot disagree.
  cookies: {
    sessionToken: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.session-token'
          : 'next-auth.session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },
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
        // Every sign-in starts unverified, whatever proved the first factor.
        // SSO authenticates who someone is; it does not stand in for the
        // second factor the PHI routes require. `account` is read only so the
        // provider stays available to future policy here.
        void account
        token.loginVerified = false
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
      }

      // A client asking for a refresh (useSession().update()) can request the
      // step-up upgrade, but it is only granted if the database says the
      // code was verified, or the device recognised, *after* this session
      // began. The browser cannot fake that.
      if (trigger === 'update' && token.id && !token.loginVerified) {
        const record = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { loginVerifiedAt: true },
        })
        const verifiedAt = record?.loginVerifiedAt?.getTime() ?? 0
        const loginAt = (token.loginAt as number) ?? 0
        if (verifiedAt > 0 && verifiedAt >= loginAt) {
          token.loginVerified = true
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
        ;(session.user as any).loginVerified = Boolean(token.loginVerified)
        ;(session.user as any).hasContactAddress = Boolean(token.hasContactAddress)
      }
      return session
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
