/**
 * Error codes the credentials sign-in puts on the wire.
 *
 * NextAuth v4 has exactly one channel back to the browser from
 * `authorize()`: the thrown error's message, which it copies into `?error=`
 * on the redirect, and which the client's `signIn()` hands back as
 * `res.error`. Returning null instead sends its own built-in
 * `CredentialsSignin`.
 *
 * So the string below is a protocol value, not a message. It is thrown by
 * src/lib/auth.ts and read by src/components/auth/LoginForm.tsx, and it lives
 * here so a client component can import it without pulling in the server-only
 * module graph behind `@/lib/auth` -- Prisma, bcrypt and the adapter.
 *
 * Deliberately a bare token with no spaces or punctuation: it round-trips
 * through URL encoding unchanged, and it carries no detail. The underlying
 * error is logged on the server and never thrown onward, because a Prisma
 * message can name the database host or the DSN and this value reaches the
 * browser.
 */

/**
 * The sign-in could not be completed for a reason that is NOT about the
 * member's credentials -- the database was unreachable, a sealed identity
 * would not open, something on our side failed.
 *
 * It exists so the login form can stop reporting an outage as a wrong
 * password. It never means "allowed": sign-in still fails closed, and the only
 * thing it changes is what the member is told. Anything genuinely about the
 * credentials stays a null return, so an unknown address, a deactivated
 * account and a wrong password remain indistinguishable from one another.
 */
export const SERVICE_UNAVAILABLE = 'ServiceUnavailable'
