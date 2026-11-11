# ChatRestore's own front door, and its workspace surfaces

Date: 2026-11-02

## The reported problem

A ChatRestore sign-up at `chatrestore.localhost:3000` received a MyVow-branded
welcome and verification email, and the confirmation link in it landed the new
user on the members area of the main site (`localhost:3000`) rather than in the
ChatRestore workspace they had signed up for.

## Root cause

`/api/auth/*` is a shared path (`SHARED_PATHS` in `src/middleware.ts`), so one
set of handlers answers every front door. Those handlers were written as MyVow:

- `src/lib/email.ts` built every link from `NEXT_PUBLIC_SITE_URL`, the main site.
- `src/app/api/auth/register/route.ts` always sent `sendVerificationEmail` and
  `sendWelcomeEmail`, the MyVow templates.
- The confirmation screen's "Sign in" button was hardcoded to `/auth/c/login`,
  the member portal.
- `/verify-email` was served only from the main site's `(main)` group, which
  wraps every child in MyVow's `Header`, `Footer` and `MobileNav`.

Nothing carried "this person came from ChatRestore" through to the email or back
from it.

## Intent

Separate the **front door**, not the account.

Identity stays shared, deliberately. One email is one person across the
platform; a MyVow member already reaches ChatRestore from their dashboard and
never signs out to do it. What is separated is whose name is on a message, which
host its links return to, and which chrome the landing page wears.

## Goals

- A ChatRestore sign-up gets ChatRestore mail whose links return to
  `chatrestore.<host>` and end in `/app`.
- A main-site sign-up is unchanged in every respect.
- The two can never cross over.
- `chatrestore.<host>` routes to the admin back office with no configuration.
- The six announced workspace surfaces become real pages.

## Non-goals

- Separate accounts, a second user table, or a second password per person.
- A second registration endpoint. One captcha-guarded POST, one token mint, one
  token consume, for both products.
- Per-product legal text. One agreement cannot have a different text per host,
  so `/privacy`, `/terms` and the rest stay shared.

## Anti-goals

- A brand chosen from the request body. That would let a caller decide which
  product a person is in, and would be a second, weaker answer to a question the
  router has already settled from the `Host` header.
- Faked model output on a surface whose weight is still training. No placeholder
  images, no sample code, nothing a member could mistake for something generated
  for them.
- Thread titles on any page other than the chat. A title is generated from the
  member's first message, so it is content, and the chat is the only page where
  the crisis lock already governs it.

## Decisions

**Brand is decided by the `Host` header**, in one place —
`src/lib/auth-brand.ts`. `brandForHost` mirrors the middleware's own prefix
match, so the brand and the router cannot disagree. Unknown or missing hosts are
MyVow, which is the product the shared endpoints were always written for. The
retired `myvowai.` host is deliberately *not* named here: the middleware
forwards it with a 308 before any handler runs, and `__tests__/branding.test.ts`
requires the old name to appear in that forwarding rule and nowhere else.

**ChatRestore owns the three pages its emails link to.**
`CHATRESTORE_OWN_PATHS` in the middleware overrides `SHARED_PATHS` for
`/verify-email`, `/reset-password` and `/forgot-password`, on ChatRestore's host
only, rewriting them into `src/app/ai/(auth)/*`. They stay shared on the coach
subdomain, which has no copy of its own and whose password resets would
otherwise 404. One implementation, two skins: the panels in
`src/components/auth/` take `brand` and `tone`.

**Shared pages resolve the brand on the server.** The page reads the header and
passes `brand` down as a prop. Reading `window.location` during render would be
a hydration mismatch; reading it in an effect would paint MyVow's copy first and
correct it a frame later.

**Found while testing: the subdomain rewrite dropped the query string.**
`new URL(routePath, request.url)` replaces the whole path-and-query of its base,
so every search parameter was being lost on both product subdomains — referral
codes on `/signup?ref=`, deep links on `/login?callbackUrl=`, and, once
ChatRestore served its own `/verify-email`, the confirmation token itself. Fixed
in `rewriteUrl()`.

**The admin forward no longer needs configuration.** `/admin` is in
`MAIN_ONLY_PREFIXES` so a subdomain forwards it, but the forward was conditional
on `NEXT_PUBLIC_APP_URL`; unset — the default on a dev machine — the request fell
through, became `/ai/admin` and 404'd. `mainSiteOrigin()` now derives the origin
from the request's own host, stripping only the labels this app serves products
on. The workspace sidebar also links to `/admin/chatrestore-cases` absolutely,
shown only to `STAFF`, `ADMIN` and `SUPER_ADMIN`.

**Three of the six surfaces keep state; three do not.** Projects, Collections
and Connectors get tables. Images, Vibe Koda and Plan get none: a schema shaped
around output nobody has seen is a guess every later migration has to carry.
Their pages are real and readable, with the one action that needs the model
disabled and the reason stated.

**The connector catalogue is code, not rows.** What a connector reaches is a
decision that ships with a release and gets read in review, never a value a
request can write. The table holds one thing per connector: the member's own
switch. Crisis escalation and the scripture index are marked mandatory and
render on and locked — a switch that can turn off the route to a human is a
switch that gets found by the wrong person on the wrong evening.

**A saved collection item's body is sealed.** It is lifted straight out of a
counseling conversation, so it uses the same envelope as a chat message
(`src/lib/encryption.ts`, AES-256-GCM at `PHI_KEY_VERSION`). The title is the
member's own label and stays readable, so the library lists without decrypting
every row.

## Deploying this

The migration is written but **not applied** — it was authored in a worktree
with no `.env`, so there was no database to apply it to.

```bash
npx prisma migrate deploy
npm run db:check
```

Until it runs, Collections, Projects and Connectors will error at runtime; the
other three pages and the whole email change work without it.

`prisma generate` fails with `EPERM` on Windows while the dev server holds
`query_engine-windows.dll.node`. Stop the server, generate, restart.

### Optional environment

`CHATRESTORE_EMAIL_FROM` — the `From` on ChatRestore's account mail, for once
its sending domain is verified. Falls back to `EMAIL_FROM`.

`NEXT_PUBLIC_CHATRESTORE_URL` already existed and still overrides the derived
`chatrestore.<host>` origin.

## What is left to the builder

- Applying the migration and confirming the three live pages against a real
  database. The integration suites could not run here for the same reason.
- `FinanceInputSet` and `CashPositionSnapshot` are unclassified in
  `src/lib/residency/classification.ts` and fail
  `__tests__/residency-classification.test.ts`. Pre-existing — they are absent
  from that map on `main` — and left alone, because whether a finance row is
  REGIONAL or GLOBAL is that feature owner's call, not a guess to make in
  passing.
- Images and Vibe Koda need their tables when their weights land. Plan needs the
  scheduling decision; it currently points at the seven-day restoration plan
  that already exists.
