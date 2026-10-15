# Code verification replaces the passkey second factor

Date: 2026-10-15
Status: approved for planning
Slice: A of three (see "What this slice is not" at the foot)

Plain ASCII only. Non-ASCII characters are silently transliterated in this
repository, and a transliterated identifier is a wrong identifier.

## Why

The passkey second factor does not work in practice. A WebAuthn ceremony
depends on the browser, the platform authenticator and the relying-party
origin all agreeing, and this app is served on a main site and two product
subdomains, so the origin that enrolled a credential is frequently not the
origin asking for it. A member who cannot complete the ceremony cannot reach
their dashboard at all: the factor is not a second lock, it is the only lock,
and it fails closed on the member rather than on an attacker.

It is replaced by a six-digit code sent to the address the account already
proved it controls.

## What v1 does today, and what is worth keeping

Before changing anything, the record of what exists:

- **Login second factor.** `LoginForm` signs in with the `credentials`
  provider, then pushes to `/auth/passkey`. `PasskeyGate` asks
  `/api/auth/me` whether the account has a credential, then enrols or
  verifies. Either route stamps `User.passkeyVerifiedAt`.
  `src/middleware.ts:389` refuses every portal route until
  `token.passkeyVerified` is true.
- **Step-up re-authentication for safety-critical actions.** The same
  ceremony, reused. `requiresReentry()` in `src/lib/reentry.ts` gates a
  conversation closed by the panic control or by the safety pipeline, with a
  five-minute window. `src/lib/panic.ts` nulls `passkeyVerifiedAt` on a panic
  so returning to counseling demands fresh re-authentication.
  `/api/chatrestore/unlock`, the closed-conversation guards, the crisis lock
  and account deletion all key off the same timestamp.
- **A separate coach stack.** `CoachUser.passkeyEnabled`,
  `CoachUser.currentChallenge` and the `Authenticator` model, deliberately
  decoupled from `User`.

Two properties of v1 are good and are preserved verbatim:

1. **The client cannot assert its own verification.** The JWT callback
   (`src/lib/auth.ts:211`) grants a session upgrade on `trigger === 'update'`
   only when the database says verification happened at or after this
   session began (`verifiedAt >= loginAt`). A browser cannot forge that. The
   ceremony changes; this check does not.
2. **SSO does not stand in for the second factor.** An Auth0 or Google
   sign-in produces an ordinary session, not a verified one. Enterprise SSO
   establishes who someone is; it does not satisfy the factor that PHI routes
   require. This stays true of the code factor.

## The one structural change: two timestamps, not one

Today a single `User.passkeyVerifiedAt` serves both jobs -- opening the
dashboard, and reopening a conversation the member fled. That conflation is
why a trusted device could not be added safely before: anything that
satisfies the login gate would also silently unlock counseling that a panic
had closed.

This slice splits them.

| Field | Satisfied by | Read by |
| --- | --- | --- |
| `User.loginVerifiedAt` | a `LOGIN` code, **or** a recognised trusted device | the middleware portal gate |
| `User.stepUpVerifiedAt` | a fresh `STEP_UP` code only, never a device | `requiresReentry`, `/api/chatrestore/unlock`, the crisis lock, account deletion |

`stepUpVerifiedAt` is the rename of today's `passkeyVerifiedAt` and keeps
every one of its semantics, including the five-minute `REENTRY_WINDOW_MS` and
`panic.ts` nulling it. `loginVerifiedAt` is new.

The consequence is exactly the promise the disclosure text already makes: a
panic costs the member their place on screen, not their session, and the way
back is a fresh verification -- on a trusted device as much as on a new one.

## Friction

Login is low-friction; money is not. A member is asked for a code at login
when the browser is not carrying a valid trusted-device cookie: a first
sign-in, a new browser or device, a cleared cookie, an expired or revoked
trust, a password reset, or an administrator reset. Otherwise the cookie
satisfies the login factor and they go straight to their dashboard.

Trust lasts 30 days, from `AUTH_TRUSTED_DEVICE_DAYS`. Setting it to `0`
disables device trust entirely and restores a code on every single login, so
the stricter policy remains one environment variable away and needs no code
change.

Device trust never applies to the safety gates, and (slice B) never to the
wallet.

## Data model

Two new models, both `REGIONAL` in
`src/lib/residency/classification.ts` -- they describe a person, exactly as
`PasskeyCredential` did.

```prisma
enum AuthCodePurpose {
  LOGIN
  STEP_UP
}

/// A six-digit verification code. Stored hashed: the plaintext exists only
/// in the message sent to the member and in the request that redeems it.
model AuthCode {
  id         String          @id @default(cuid())
  userId     String
  user       User            @relation(fields: [userId], references: [id], onDelete: Cascade)
  purpose    AuthCodePurpose
  codeHash   String
  /// Which channels the code actually went out on, for support questions.
  channels   String
  expiresAt  DateTime
  attempts   Int             @default(0)
  consumedAt DateTime?
  createdAt  DateTime        @default(now())

  @@index([userId, purpose, createdAt])
  @@index([expiresAt])
  @@map("auth_codes")
}

/// A browser that has completed a LOGIN code and may skip the next one.
/// Only the hash of the cookie's token is stored, so a database reader
/// cannot mint a cookie.
model TrustedDevice {
  id         String    @id @default(cuid())
  userId     String
  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  tokenHash  String    @unique
  /// Coarse label for the member's own device list: "Chrome on Windows".
  label      String?
  lastSeenAt DateTime  @default(now())
  expiresAt  DateTime
  revokedAt  DateTime?
  createdAt  DateTime  @default(now())

  @@index([userId])
  @@map("trusted_devices")
}
```

On `User`: `passkeyVerifiedAt` is renamed to `stepUpVerifiedAt`,
`loginVerifiedAt DateTime?` is added, and `webauthnChallenge` is dropped.
The `passkeys` relation is dropped and `authCodes` / `trustedDevices` are
added.

Dropped entirely: the `PasskeyCredential` model, the `Authenticator` model,
`CoachUser.passkeyEnabled` and `CoachUser.currentChallenge`.

Migrations follow the project workflow: `prisma migrate diff
--from-migrations` then `deploy`, stripping the pgvector `DROP INDEX` the
diff always emits. The rename is expressed as a rename, not a drop and add,
so live timestamps survive.

## The flow

1. **Password.** `LoginForm` calls `signIn('credentials')` as it does today.
   The session exists and is unverified.
2. **Device check.** The login gate calls `POST /api/auth/device/check`. If
   the request carried a trusted-device cookie matching an unexpired,
   unrevoked row for this user, the server stamps `loginVerifiedAt`, rotates
   the cookie token and answers `{ trusted: true }`. The client refreshes the
   session and proceeds to `/auth/welcome`. No code is sent. This is a POST
   because it mutates -- it stamps a timestamp and rotates a token -- and
   `GET /api/auth/me` stays the read-only summary it is today.
3. **Code request.** Otherwise `POST /api/auth/code/request` with
   `{ purpose: 'LOGIN' }` generates six digits from `crypto.randomInt`,
   hashes them, writes an `AuthCode` with a five-minute expiry, invalidates
   any earlier unconsumed code of the same purpose, and sends the plaintext
   to the account's email -- and to its phone when an SMS sender is
   configured, read through `getIdentity()` so the sealed value is never
   touched directly. It responds `{ sent: true, expiresAt }` and never the
   code.
4. **Entry.** `/auth/verify?next=<token>` renders the six-digit input with a
   live countdown, a resend available after 60 seconds, and plain wording
   about the spam folder. The `next` marker is the existing opaque
   `encodeNext` token, forwarded verbatim and re-validated by
   `/auth/welcome`; the gate URL still does not announce the dashboard it is
   about to open.
5. **Verification.** `POST /api/auth/code/verify` loads the newest
   unconsumed code for `(userId, purpose)`, compares in constant time,
   increments `attempts`, and on success consumes the row and stamps the
   matching timestamp. A `LOGIN` success also mints a trusted device and sets
   the cookie when trust is enabled.
6. **Through the gate.** The client calls `useSession().update()`. The JWT
   callback re-reads the database, sees `loginVerifiedAt >= loginAt`, and
   sets `token.loginVerified`. Middleware opens the portal.
7. **Expiry.** When the countdown reaches zero the page stops accepting
   input, signs the half-authenticated session out, and returns to the portal
   login page with a message saying the code expired and to check the spam
   folder -- not a bare redirect that looks like a failure.

The safety gates use the same two endpoints with `purpose: 'STEP_UP'` and
their own copy. Nothing about `requiresReentry`, `LOCKED_STATUSES` or the
unlock route's logic changes beyond the field name.

## Why a wrong code is answered honestly

The member is told which thing went wrong -- the code does not match, the
code expired, too many attempts -- because a member who is told only "that
did not work" retries a correct code against an expired row and concludes the
product is broken. This is their own account, reached with their own
password; there is no attacker on the other side of these three messages who
does not already know which case they are in.

The one thing never distinguished is whether an account exists:
`/api/auth/code/request` answers identically for an unknown address, so it is
not an enumeration oracle.

## Self-guarding

The hardening is a property of the code path, not a message to anyone:

- **Hashed at rest.** A stolen database dump yields no redeemable code.
- **Never echoed.** The plaintext appears in the outbound message and in the
  verify request body, and nowhere else -- not in a log line, not in a
  response body, not in a URL or query string, not in an error.
- **Constant-time comparison**, so response timing does not leak a prefix.
- **Five attempts**, then the row is consumed and the member must request a
  new code. Guessing one six-digit code within five attempts is 1 in 200,000
  per code.
- **Single use and purpose-scoped.** A `LOGIN` code cannot satisfy a
  `STEP_UP`, and a consumed code cannot be replayed. Requesting a new code
  invalidates the previous one, so only one code is ever live.
- **Rate limited** per account and per IP on both request and verify, via
  the existing `rateLimit` helper.
- **Session-bound.** Both endpoints require the password session. A code
  cannot be requested for, or redeemed against, an account the caller has not
  already authenticated as. The code is a second factor and never a primary
  one -- which is precisely why NextAuth's `VerificationToken` table was not
  reused for it.
- **Trusted-device tokens** are high-entropy random values, stored only as
  hashes, in an httpOnly, Secure, SameSite=Lax cookie, rotated on every use,
  revoked on password reset and on account deletion.

### The prompt-injection boundary

The request asks that the authentication system withstand a prompt injection
that tells an agent to ignore its instructions. Being precise about this
matters, because it is the difference between a real defence and a
reassuring one: prompt injection is not a weakness in an authentication
protocol, and no algorithm inside the login flow can repair it. A model that
can be talked into misusing a capability is only dangerous if it holds the
capability.

So the defence is a boundary, and the boundary is capability, not wording:

- The ChatRestore assistant's tool surface exposes **no** means to issue a
  code, read a code, verify a code, stamp either timestamp, mint a trusted
  device, or sign a session in. There is therefore no instruction that can be
  smuggled into a conversation, a case profile, a scripture note or an
  uploaded document that reaches the auth path, because the path is not
  reachable from where the model runs.
- No verification code, code hash, device token or session token is ever
  placed in a model prompt or context window.
- A test pins both statements, so a future tool registration that would
  cross the boundary fails the build rather than shipping.

Instructions found in any content the assistant reads are data. Only the
server decides whether a factor is satisfied, and it decides it from a
database row, never from text.

## Removal

Deleted: `src/lib/webauthn.ts`, `src/components/auth/PasskeyGate.tsx`,
`src/app/auth/passkey/`, and all five routes under
`src/app/api/auth/passkey/`. The `passkey` CredentialsProvider leaves
`src/lib/auth.ts`; the passkey button, the `startAuthentication` import and
the passkey copy leave `LoginForm`. `@simplewebauthn/browser` and
`@simplewebauthn/server` leave `package.json`.

Renamed through: `token.passkeyVerified` to `token.loginVerified`,
`session.user.passkeyVerified` to `loginVerified`, `isStepUpExempt` gains
`/auth/verify`, `/api/auth/me` loses `hasPasskey` and reports
`loginVerified`. The "unlock with your passkey" copy in
`src/lib/closed-conversation.ts`, `CrisisLock`, `plan-view` and the
disclosure text becomes "unlock with a verification code". The reader in
`src/app/admin/on-demand-pastors/page.tsx` follows the rename.

Roughly ten test files and `scripts/seed-coach.ts` follow.

## Testing

Test-driven, failing test first. The suite runs `--runInBand` and ignores
`.claude` worktrees; affected suites are baselined against a stash before
anything is attributed to this work, because the full suite is not green.

- Code generation: six digits, uniformly drawn, hashed before storage,
  plaintext absent from the row.
- Verification: correct code consumes and stamps; wrong code increments and
  refuses; a sixth attempt refuses even with the right code; an expired code
  refuses; a consumed code refuses a second time.
- Purpose isolation: a `LOGIN` code does not satisfy a `STEP_UP` and the
  reverse.
- Session upgrade forgery: a client claiming verification without a database
  stamp is refused; a stamp older than `loginAt` does not upgrade.
- Middleware: an unverified session is sent to `/auth/verify`; `/auth/verify`
  itself is exempt; an admin API answers 401 rather than redirecting.
- Trusted device: a valid cookie skips the code and rotates the token; an
  expired, revoked or foreign token does not; a password reset revokes.
- Safety parity: a trusted device does **not** satisfy `requiresReentry`; a
  panic still forces a fresh `STEP_UP`; `LOCKED_STATUSES` and
  `CLOSED_STATUSES` stay pinned to each other as they are today.
- Enumeration: `request` responds identically for a known and an unknown
  account.
- The agent boundary, as described above.

## What this slice is not

Decided with the owner and recorded here so the next spec does not re-ask,
but explicitly out of scope for slice A:

**Slice B -- authenticator app for money.** A TOTP factor (Google
Authenticator or equivalent) enrolled by coaches, staff, ambassadors and
clients, and required before any transfer or withdrawal leaves a wallet.
Enforced server-side at the money chokepoints -- `/api/shop/withdraw`,
`withdraw()` in `src/lib/shop/payouts.ts`, `payFromWallet` -- and not only
behind a disabled button. RFC 6238 over Node's built-in `crypto` needs no new
cryptography dependency; QR rendering needs one small one.

**Recovery is administrator-mediated, not self-service.** There are no
printed recovery codes. A member who loses their device emails an
administrator, who verifies that they own the account and then resets the
enrolment so the member enrols a new device from scratch. The reset is an
audited action.

**Slice C -- device binding for the Earnings surface.** Trusted devices
mapped to the Earnings page, so the wallet is reachable only from a device
the owner has bound.

**The withdrawal window**, which belongs with the money work. Money requests
are accepted and approved every Friday at 12:00 noon. The withdrawal control
is live only for a balance of $100 or more and only within the 24 hours
before that cutoff -- Thursday 12:00 to Friday 12:00 -- and is greyed out
otherwise. The gate must be enforced in `withdraw()` as well as in the UI; a
greyed button is a courtesy, not a control. Note that this `$100` balance
floor is a different quantity from the existing
`minWithdrawalCents()` (default `100` cents, one dollar, via
`SHOP_MIN_WITHDRAWAL_CENTS`) and does not replace it.

**Open question for slice B, not for this one:** "Friday 12:00 noon" needs a
timezone. Left unstated it is wrong for most of the user base, and a payout
window that opens at the wrong hour is a support load. UTC is the only
convention this repository currently uses.
