# Slice 22b-1: Storefront Chatbox, Presence and Response Time

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the storefront's `CONTACT_CTA` section into a real chatbox a signed-in member uses to reach a coach, record whether that coach is online and how fast she replies, and surface both on her storefront.

**Architecture:** The chatbox reuses the existing `Conversation` / `ConversationParticipant` / `Message` models and the coach's existing messages inbox rather than adding a second messaging system. Two things genuinely do not exist and are added: a `UserPresence` heartbeat table (online is "seen within a window", not a stored boolean, so a closed browser goes offline on its own) and write-once `firstInboundAt` / `firstReplyAt` on `Conversation` for time-to-first-reply. Both are RECORDED here and do not yet change directory ranking.

**Tech Stack:** Next.js App Router (RSC + client components), Prisma on Postgres, zod at the API boundary, jest (`--runInBand`), Tailwind.

**Spec:** `docs/superpowers/specs/2026-10-10-slice-22-coach-storefront-and-gigs-design.md` (section 4.4; decisions 15 and 16)

## Scope

This plan covers **spec section 4.4 only**. Custom offers (4.5) are a separate plan, **22b-2**, because they are a commerce subsystem -- a model, a moderation pass, and an escrow booking -- that happens to live inside a chat thread. They depend on this plan (an offer lives in a `Conversation`); this plan does not depend on them.

On completion: a signed-in member can open a coach's storefront, click "Chat with your coach before booking a session", send a message that lands in the coach's existing inbox, and see whether the coach is online. The coach's median response time appears on her storefront once she has enough threads for it to mean anything.

**Explicitly NOT in this plan:** changing directory order (that is Slice 24 -- see Global Constraints), any guest or email-capture messaging path, and reading or moderating private message bodies.

## Global Constraints

- **Plain ASCII only.** Non-ASCII characters are silently transliterated in this repository. Use HTML entities in JSX (`&mdash;`, `&rsquo;`) and `--` in comments. Verify by codepoint: `grep -nP '[^\x00-\x7F]'`. An em dash that LOOKS fine in a terminal may be U+2014.
- **Lint is a real gate now and it starts from zero.** `npm run lint` runs `eslint src --ext .ts,.tsx --max-warnings 0`. It must stay at zero. A lint failure here is real signal, unlike the jest suite.
- **Run tests as:** `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude"`. The bare `npx jest` exhausts Postgres connections; the `.claude` worktrees hold duplicate copies of every test file.
- **The jest suite is NOT green and its failures are non-deterministic** (Postgres connection exhaustion: `FATAL: sorry, too many clients already`). Judge your change only by the suites you touch, run in isolation. The total is not a verdict.
- **Integration tests** need `@jest-environment node`, `export {}` for module scope, and the repoint-then-require pattern: set `process.env.DATABASE_URL` to the `myvow_test` database BEFORE any `require` of app code. Any test that runs a destructive statement must first assert `SELECT current_database()` equals `myvow_test` and throw otherwise.
- **Migrations:** `prisma migrate diff --from-migrations` then `migrate deploy`, never `--from-schema-datasource`. **Every diff this repo emits contains a pgvector `DROP INDEX` you MUST delete before applying.** Verify afterwards with `npm run db:check`, which replays history into a shadow database and reports drift. **Then run `npm run test:db:reset`** before any integration suite, or unrelated suites fail with "column does not exist".
- **Every new Prisma model must be added to `MODEL_CLASSIFICATION`** in `src/lib/residency/classification.ts`, or `__tests__/residency-classification.test.ts` fails the build.
- **Ownership is fail-closed:** another user's row is a **404**, never a 403.
- **Dashboard components that hold state or pass lucide icons to children need `'use client'`**, or the page renders blank (RSC boundary).
- **Do not start a dev server.** One may already be running on port 3001. Verification is tests plus `tsc` plus `npm run lint`.
- Commit after every task. Local `main`; **do not push**.

## Review Focus

Five input classes the spec implies that no happy path exercises. Each has its test pinned to the task that owns it.

1. **A signed-out visitor posting directly to the message API** must be refused at the API, not merely hidden in the UI -- otherwise "registration is mandatory" is a disabled button, which is not a guard -- Task 4.
2. **A blocked pair** (either direction) must not be able to open or post into a storefront thread; `Block` already exists and the chatbox must honour it -- Task 4.
3. **A second inbound message, or a second coach reply**, must not move `firstInboundAt` / `firstReplyAt` -- they are write-once, or the metric silently becomes "most recent reply" -- Task 3.
4. **A coach with no `UserPresence` row at all** (never opened a dashboard since this shipped) must read as offline, not throw and not read as online -- Task 2.
5. **A coach below the thread floor** must have her response time WITHHELD, not rendered as a confident number from one sample -- Task 5.

---

### Task 1: Presence and response-time schema

**Files:**
- Modify: `prisma/schema.prisma`
- Modify: `src/lib/residency/classification.ts`
- Create: `prisma/migrations/<timestamp>_user_presence_and_response_time/migration.sql`

**Interfaces:**
- Consumes: nothing.
- Produces: `UserPresence { userId @id, lastSeenAt }` with `@@index([lastSeenAt])`; `Conversation.firstInboundAt DateTime?` and `Conversation.firstReplyAt DateTime?`.

- [ ] **Step 1: Add the model and the two columns**

In `prisma/schema.prisma`, after the `Conversation` model, add:

```prisma
/// One row per user, upserted by a heartbeat from an open dashboard tab.
///
/// Deliberately a separate table rather than columns on User: User carries
/// sealed PII under row-level security, and a row rewritten on every heartbeat
/// has no business sharing that table's contention or its policies.
///
/// There is no `isOnline` boolean on purpose. Online is derived as "lastSeenAt
/// within PRESENCE_WINDOW_SECONDS", so a browser that closes without saying
/// goodbye goes offline on its own and no cleanup job is needed.
model UserPresence {
  userId     String   @id
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  lastSeenAt DateTime @default(now())

  @@index([lastSeenAt])
  @@map("user_presence")
}
```

Add the back-relation `presence UserPresence?` to the `User` model, beside its other relations.

Inside the `Conversation` model, add:

```prisma
  /// Time-to-first-reply, measured on the thread because that is what it is a
  /// property of. Both are WRITE-ONCE (set only while null): a long thread
  /// must measure the first reply, not the most recent one.
  firstInboundAt DateTime?
  firstReplyAt   DateTime?
```

- [ ] **Step 2: Classify the new model**

In `src/lib/residency/classification.ts`, beside the other messaging entries (`Conversation` is already there as `REGIONAL`), add:

```ts
  // When an identifiable person was last active. Behavioural data about a
  // named user, so it follows Conversation rather than the config tables.
  UserPresence: 'REGIONAL',
```

- [ ] **Step 3: Generate the migration**

`migrate diff --from-migrations` REQUIRES a shadow database; without
`--shadow-database-url` the command fails. Create a scratch one, diff, then
drop it (this is the documented workflow for this repository):

```bash
SHADOW="postgresql://postgres:postgres@localhost:5433/myvow_shadow_22b1"
npx prisma db execute --url "postgresql://postgres:postgres@localhost:5433/postgres"   --stdin <<< 'DROP DATABASE IF EXISTS myvow_shadow_22b1; CREATE DATABASE myvow_shadow_22b1;'
npx prisma migrate diff --from-migrations prisma/migrations   --to-schema-datamodel prisma/schema.prisma   --shadow-database-url "$SHADOW" --script > prisma/migrations/temp.sql
```

Drop `myvow_shadow_22b1` again once the migration is applied.

Open `prisma/migrations/temp.sql` and **delete the pgvector `DROP INDEX "sermon_chunks_embedding_idx"` line** -- every diff emits it and applying it drops a production index. Confirm the remainder is only: one `CREATE TABLE "user_presence"`, its two indexes, its foreign key, and two `ALTER TABLE "conversations" ADD COLUMN`. If anything else appears, STOP and report rather than applying.

```bash
mkdir -p prisma/migrations/20261012120000_user_presence_and_response_time
mv prisma/migrations/temp.sql prisma/migrations/20261012120000_user_presence_and_response_time/migration.sql
npx prisma migrate deploy
npx prisma generate
```

- [ ] **Step 4: Verify the migration and reset the test database**

Run: `npm run db:check`
Expected: `No drift: the migration history rebuilds schema.prisma exactly`, with the pgvector `DROP INDEX` reported as ignored-and-not-expressible.

Run: `npm run test:db:reset`
Expected: `myvow_test is ready.`

- [ ] **Step 5: Verify the residency guard and typecheck**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "residency-classification"`
Expected: PASS -- this is the proof the new model is classified.

Run: `npx tsc --noEmit` -- expected exit 0.
Run: `npm run lint` -- expected exit 0.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/residency/classification.ts
git commit -m "feat(coach): presence and response-time schema

UserPresence is a heartbeat table, not a boolean: online is derived as
lastSeenAt within a window, so a browser that closes without saying goodbye
goes offline on its own and nothing has to sweep. Kept off User, which carries
sealed PII under RLS and should not share a per-heartbeat write's contention.

firstInboundAt/firstReplyAt live on Conversation because time-to-first-reply
is a property of the thread."
```

---

### Task 2: The presence module and its heartbeat

**Files:**
- Create: `src/lib/presence/presence.ts`
- Create: `src/app/api/presence/heartbeat/route.ts`
- Create: `__tests__/presence.integration.test.ts`

**Interfaces:**
- Consumes: `prisma`; `requireActor` from `@/lib/course-builder/http`.
- Produces:
  - `PRESENCE_WINDOW_SECONDS = 90`
  - `isOnlineAt(lastSeenAt: Date | null | undefined, now?: Date): boolean` -- pure
  - `touchPresence(userId: string): Promise<void>`
  - `isUserOnline(userId: string): Promise<boolean>`
  - `onlineSince(userIds: string[]): Promise<Map<string, boolean>>` -- batch, for lists

- [ ] **Step 1: Write the failing test**

Create `__tests__/presence.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */

/**
 * Presence: online is derived from a heartbeat, never stored as a boolean.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const presence = require('@/lib/presence/presence') as typeof import('@/lib/presence/presence')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
async function makeUser(): Promise<string> {
  n += 1
  const u = await prisma.user.create({
    data: { email: `pres-${n}-${run}@test.invalid`, firstName: 'P', lastName: `U${n}` },
    select: { id: true },
  })
  return u.id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('isOnlineAt (pure)', () => {
  it('REGRESSION: a user with no presence row at all is offline, not online and not a throw', () => {
    // Every user is in this state until they next open a dashboard tab.
    expect(presence.isOnlineAt(null)).toBe(false)
    expect(presence.isOnlineAt(undefined)).toBe(false)
  })

  it('is online inside the window and offline once it lapses', () => {
    const now = new Date('2026-10-12T12:00:00Z')
    const inside = new Date(now.getTime() - (presence.PRESENCE_WINDOW_SECONDS - 5) * 1000)
    const lapsed = new Date(now.getTime() - (presence.PRESENCE_WINDOW_SECONDS + 5) * 1000)
    expect(presence.isOnlineAt(inside, now)).toBe(true)
    expect(presence.isOnlineAt(lapsed, now)).toBe(false)
  })

  it('REGRESSION: lapsing needs no job to have run', () => {
    // The whole reason online is derived rather than stored.
    const now = new Date('2026-10-12T12:00:00Z')
    const old = new Date('2020-01-01T00:00:00Z')
    expect(presence.isOnlineAt(old, now)).toBe(false)
  })
})

describe('touchPresence / isUserOnline', () => {
  it('a heartbeat makes the user online', async () => {
    const userId = await makeUser()
    expect(await presence.isUserOnline(userId)).toBe(false)
    await presence.touchPresence(userId)
    expect(await presence.isUserOnline(userId)).toBe(true)
  })

  it('REGRESSION: a second heartbeat updates rather than failing on the primary key', async () => {
    const userId = await makeUser()
    await presence.touchPresence(userId)
    await presence.touchPresence(userId)
    expect(await prisma.userPresence.count({ where: { userId } })).toBe(1)
  })

  it('a stale row reads offline', async () => {
    const userId = await makeUser()
    await presence.touchPresence(userId)
    await prisma.userPresence.update({
      where: { userId },
      data: { lastSeenAt: new Date(Date.now() - 86_400_000) },
    })
    expect(await presence.isUserOnline(userId)).toBe(false)
  })
})

describe('onlineSince (batch)', () => {
  it('reports each id, including ones with no row', async () => {
    const online = await makeUser()
    const never = await makeUser()
    await presence.touchPresence(online)
    const map = await presence.onlineSince([online, never])
    expect(map.get(online)).toBe(true)
    expect(map.get(never)).toBe(false)
  })

  it('an empty list does not query and returns an empty map', async () => {
    const map = await presence.onlineSince([])
    expect(map.size).toBe(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "presence"`
Expected: FAIL -- cannot find module `@/lib/presence/presence`.

- [ ] **Step 3: Write the module**

Create `src/lib/presence/presence.ts`:

```ts
/**
 * Who is online right now.
 *
 * Online is DERIVED from a heartbeat timestamp, never stored as a boolean. A
 * browser that closes without saying goodbye simply stops heartbeating and
 * lapses on its own, so nothing has to sweep stale rows and no user is left
 * showing as available when they are not.
 *
 * `isOnlineAt` is pure so the window rule is testable without a database.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

/**
 * How long a heartbeat counts for. Longer than the client's heartbeat interval
 * by enough that one dropped request does not flicker a coach offline.
 */
export const PRESENCE_WINDOW_SECONDS = 90

/** Whether a last-seen timestamp still counts as online. Pure. */
export function isOnlineAt(
  lastSeenAt: Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!lastSeenAt) return false
  return now.getTime() - lastSeenAt.getTime() <= PRESENCE_WINDOW_SECONDS * 1000
}

/** Records that this user is active now. Idempotent per user. */
export async function touchPresence(userId: string): Promise<void> {
  const lastSeenAt = new Date()
  await prisma.userPresence.upsert({
    where: { userId },
    update: { lastSeenAt },
    create: { userId, lastSeenAt },
  })
}

export async function isUserOnline(userId: string): Promise<boolean> {
  const row = await prisma.userPresence.findUnique({
    where: { userId },
    select: { lastSeenAt: true },
  })
  return isOnlineAt(row?.lastSeenAt)
}

/**
 * Online state for several users in one query, for a list view. Every id asked
 * about appears in the map, including ids with no row at all.
 */
export async function onlineSince(userIds: string[]): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>()
  if (userIds.length === 0) return map

  const rows = await prisma.userPresence.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true, lastSeenAt: true },
  })
  const seen = new Map(rows.map((r) => [r.userId, r.lastSeenAt]))
  const now = new Date()
  for (const id of userIds) map.set(id, isOnlineAt(seen.get(id), now))
  return map
}
```

- [ ] **Step 4: Write the heartbeat route**

Create `src/app/api/presence/heartbeat/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { handle, requireActor } from '@/lib/course-builder/http'
import { touchPresence } from '@/lib/presence/presence'

export const dynamic = 'force-dynamic'

/**
 * Records that the caller is active. Called on an interval by an open
 * dashboard tab.
 *
 * A heartbeat only ever records the CALLER -- there is no body and no user id
 * to supply, so one account can never mark another as online.
 */
export async function POST() {
  return handle(async () => {
    const actor = await requireActor()
    await touchPresence(actor.userId)
    return NextResponse.json({ ok: true })
  })
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "presence"`
Expected: PASS, 8 tests.

Run: `npx tsc --noEmit` and `npm run lint` -- both exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/presence src/app/api/presence __tests__/presence.integration.test.ts
git commit -m "feat(coach): presence heartbeat and the derived online rule

Online is derived from lastSeenAt within a window, so lapsing needs no job and
a user with no row at all reads offline rather than throwing. The heartbeat
route records only the caller, so one account cannot mark another online."
```

---

### Task 3: Response-time recording and the median

**Files:**
- Create: `src/lib/presence/response-time.ts`
- Create: `__tests__/response-time.test.ts`
- Create: `__tests__/response-time.integration.test.ts`

**Interfaces:**
- Consumes: `prisma`.
- Produces:
  - `RESPONSE_TIME_THREAD_FLOOR = 3`
  - `medianMinutes(samples: number[]): number | null` -- pure; null below the floor
  - `recordThreadTiming(tx, conversationId, senderIsCoach: boolean, at: Date): Promise<void>` -- write-once
  - `coachResponseMinutes(coachUserId: string): Promise<number | null>`

- [ ] **Step 1: Write the failing pure test**

Create `__tests__/response-time.test.ts`:

```ts
import {
  medianMinutes,
  RESPONSE_TIME_THREAD_FLOOR,
} from '@/lib/presence/response-time'

describe('medianMinutes', () => {
  it('REGRESSION: withholds below the thread floor rather than reporting one sample', () => {
    // A confident number from one thread is worse than no number.
    expect(medianMinutes([12])).toBeNull()
    expect(medianMinutes([12, 20])).toBeNull()
    expect(medianMinutes([])).toBeNull()
  })

  it('reports once there are enough threads', () => {
    expect(RESPONSE_TIME_THREAD_FLOOR).toBe(3)
    expect(medianMinutes([10, 20, 30])).toBe(20)
  })

  it('REGRESSION: is a median, not a mean -- one holiday absence cannot define a year', () => {
    // The mean of these is 2887; the median is 20.
    expect(medianMinutes([10, 20, 30, 40, 14_335])).toBe(20)
  })

  it('averages the two middle samples on an even count', () => {
    expect(medianMinutes([10, 20, 30, 40])).toBe(25)
  })

  it('does not care about input order', () => {
    expect(medianMinutes([30, 10, 20])).toBe(20)
  })

  it('rounds to a whole minute', () => {
    expect(Number.isInteger(medianMinutes([1, 2, 4]) as number)).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "response-time"`
Expected: FAIL -- cannot find module.

- [ ] **Step 3: Write the module**

Create `src/lib/presence/response-time.ts`:

```ts
/**
 * How fast a coach replies.
 *
 * Measured on the THREAD, because time-to-first-reply is a property of the
 * conversation rather than of any one message. Both timestamps are write-once:
 * a long thread must measure the first reply, not the most recent one.
 *
 * Reported as a MEDIAN, never a mean -- one holiday absence would otherwise
 * define a year of service -- and withheld entirely below a floor, because a
 * confident number drawn from one thread is worse than no number.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** Threads needed before a median is worth showing anyone. */
export const RESPONSE_TIME_THREAD_FLOOR = 3

/** The median of the samples in whole minutes, or null below the floor. Pure. */
export function medianMinutes(samples: number[]): number | null {
  if (samples.length < RESPONSE_TIME_THREAD_FLOOR) return null
  const sorted = [...samples].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const value =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
  return Math.round(value)
}

/**
 * Stamps the thread's first inbound message and the coach's first reply to it.
 *
 * Write-once by construction: each update is conditional on the column still
 * being null, so a second inbound message or a second reply changes nothing.
 * Takes a transaction client so it can run inside the same transaction as the
 * message write.
 */
export async function recordThreadTiming(
  tx: Prisma.TransactionClient,
  conversationId: string,
  senderIsCoach: boolean,
  at: Date
): Promise<void> {
  if (!senderIsCoach) {
    await tx.conversation.updateMany({
      where: { id: conversationId, firstInboundAt: null },
      data: { firstInboundAt: at },
    })
    return
  }
  // A reply only counts once something has been asked.
  await tx.conversation.updateMany({
    where: { id: conversationId, firstReplyAt: null, firstInboundAt: { not: null } },
    data: { firstReplyAt: at },
  })
}

/**
 * This coach's median time-to-first-reply in minutes, or null when she has too
 * few answered threads for the number to mean anything.
 */
export async function coachResponseMinutes(coachUserId: string): Promise<number | null> {
  const threads = await prisma.conversation.findMany({
    where: {
      participants: { some: { userId: coachUserId } },
      firstInboundAt: { not: null },
      firstReplyAt: { not: null },
    },
    select: { firstInboundAt: true, firstReplyAt: true },
  })
  const samples = threads
    .map((t) => (t.firstReplyAt!.getTime() - t.firstInboundAt!.getTime()) / 60_000)
    .filter((m) => m >= 0)
  return medianMinutes(samples)
}
```

- [ ] **Step 4: Run the pure test**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "response-time.test"`
Expected: PASS, 6 tests.

- [ ] **Step 5: Write the write-once integration test**

Create `__tests__/response-time.integration.test.ts`. Use the same boilerplate header as `__tests__/presence.integration.test.ts` (jest-environment node, `export {}`, repoint-then-require). Require `@/lib/prisma` and `@/lib/presence/response-time`.

Helper: create two users (a buyer and a coach), a `Conversation`, and two `ConversationParticipant` rows.

```ts
describe('recordThreadTiming', () => {
  it('stamps the first inbound message and the coach first reply', async () => {
    const { conversationId } = await makeThread()
    const t0 = new Date('2026-10-12T10:00:00Z')
    const t1 = new Date('2026-10-12T10:30:00Z')
    await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
    await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, true, t1))

    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstInboundAt: true, firstReplyAt: true },
    })
    expect(row?.firstInboundAt?.toISOString()).toBe(t0.toISOString())
    expect(row?.firstReplyAt?.toISOString()).toBe(t1.toISOString())
  })

  it('REGRESSION: a second inbound message does not move firstInboundAt', async () => {
    const { conversationId } = await makeThread()
    const t0 = new Date('2026-10-12T10:00:00Z')
    await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, false, new Date('2026-10-12T11:00:00Z'))
    )
    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstInboundAt: true },
    })
    expect(row?.firstInboundAt?.toISOString()).toBe(t0.toISOString())
  })

  it('REGRESSION: a second coach reply does not move firstReplyAt', async () => {
    // Without this the metric silently becomes "most recent reply".
    const { conversationId } = await makeThread()
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, false, new Date('2026-10-12T10:00:00Z'))
    )
    const t1 = new Date('2026-10-12T10:30:00Z')
    await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, true, t1))
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, true, new Date('2026-10-12T18:00:00Z'))
    )
    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstReplyAt: true },
    })
    expect(row?.firstReplyAt?.toISOString()).toBe(t1.toISOString())
  })

  it('REGRESSION: a coach message before any inbound one does not count as a reply', async () => {
    const { conversationId } = await makeThread()
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, true, new Date('2026-10-12T10:00:00Z'))
    )
    const row = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { firstReplyAt: true, firstInboundAt: true },
    })
    expect(row?.firstInboundAt).toBeNull()
    expect(row?.firstReplyAt).toBeNull()
  })
})

describe('coachResponseMinutes', () => {
  it('withholds below the floor and reports above it', async () => {
    const coachUserId = await makeUser()
    expect(await coachResponseMinutes(coachUserId)).toBeNull()

    // Three answered threads, 10 / 20 / 30 minutes.
    for (const minutes of [10, 20, 30]) {
      const { conversationId } = await makeThread(coachUserId)
      const t0 = new Date('2026-10-12T10:00:00Z')
      await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
      await prisma.$transaction((tx) =>
        recordThreadTiming(tx, conversationId, true, new Date(t0.getTime() + minutes * 60_000))
      )
    }
    expect(await coachResponseMinutes(coachUserId)).toBe(20)
  })

  it('ignores a thread that was never answered', async () => {
    const coachUserId = await makeUser()
    for (const minutes of [10, 20, 30]) {
      const { conversationId } = await makeThread(coachUserId)
      const t0 = new Date('2026-10-12T10:00:00Z')
      await prisma.$transaction((tx) => recordThreadTiming(tx, conversationId, false, t0))
      await prisma.$transaction((tx) =>
        recordThreadTiming(tx, conversationId, true, new Date(t0.getTime() + minutes * 60_000))
      )
    }
    const { conversationId } = await makeThread(coachUserId)
    await prisma.$transaction((tx) =>
      recordThreadTiming(tx, conversationId, false, new Date('2026-10-12T10:00:00Z'))
    )
    // Still the median of the three answered ones.
    expect(await coachResponseMinutes(coachUserId)).toBe(20)
  })
})
```

- [ ] **Step 6: Run both suites, typecheck, lint**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "response-time"`
Expected: PASS, 12 tests across the two files.

Run: `npx tsc --noEmit` and `npm run lint` -- both exit 0.

- [ ] **Step 7: Commit**

```bash
git add src/lib/presence/response-time.ts __tests__/response-time.test.ts __tests__/response-time.integration.test.ts
git commit -m "feat(coach): record time-to-first-reply, report it as a withheld median

Both timestamps are write-once through a null-conditional updateMany, so a
second inbound message or a second reply changes nothing -- without that the
metric silently becomes 'most recent reply'. A coach message before any
inbound one is not a reply.

Reported as a median rather than a mean, so one holiday absence cannot define
a year, and withheld entirely below three answered threads, because a
confident number from one sample is worse than no number."
```

---

### Task 4: The storefront chat API

**Files:**
- Create: `src/lib/coach-chat/threads.ts`
- Create: `src/app/api/coach/chat/[handle]/route.ts`
- Create: `__tests__/coach-chat-routes.integration.test.ts`

**Interfaces:**
- Consumes: `isBlockedEither` from `@/lib/social/block`; `recordThreadTiming` (Task 3); `handle`, `requireActor`, `limitWrites`, `parseBody` from `@/lib/course-builder/http`; `notify` from `@/lib/notifications/notify`.
- Produces:
  - `openThread(buyerUserId: string, coachHandle: string): Promise<{ conversationId: string } | null>` -- null when the handle does not resolve to a published coach
  - `postMessage(input: { conversationId: string; senderUserId: string; body: string }): Promise<{ id: string } | null>` -- null when the sender is not a participant
  - `listThreadMessages(conversationId: string, viewerUserId: string, take?: number)`

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-chat-routes.integration.test.ts` with the standard integration boilerplate (jest-environment node, `export {}`, repoint-then-require), the `getServerSession` mock pattern used by `__tests__/coach-storefront-routes.integration.test.ts`, and these cases:

```ts
describe('POST /api/coach/chat/[handle]', () => {
  it('REGRESSION: a signed-out visitor is refused at the API, not just in the UI', async () => {
    // "Registration is mandatory" has to be a guard, not a disabled button.
    getServerSession.mockResolvedValue(null)
    const res = await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    expect(res.status).toBe(401)
    expect(await prisma.message.count()).toBe(messagesBefore)
  })

  it('a signed-in member opens a thread and the message lands', async () => {
    actAs(buyerId)
    const res = await route.POST(jsonReq({ body: 'Do you work with couples?' }), ctx(coachHandle))
    expect(res.status).toBe(201)
    const convo = await prisma.conversation.findFirst({
      where: { participants: { some: { userId: buyerId } } },
      include: { messages: true, participants: true },
    })
    expect(convo?.messages.map((m) => m.body)).toEqual(['Do you work with couples?'])
    expect(convo?.participants.map((p) => p.userId).sort()).toEqual([buyerId, coachUserId].sort())
  })

  it('a second message reuses the same thread rather than opening another', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'one' }), ctx(coachHandle))
    await route.POST(jsonReq({ body: 'two' }), ctx(coachHandle))
    expect(
      await prisma.conversation.count({ where: { participants: { some: { userId: buyerId } } } })
    ).toBe(1)
  })

  it('REGRESSION: a blocked pair cannot open or post into a storefront thread', async () => {
    // Block already exists; the chatbox must honour it in BOTH directions.
    await blockUser(coachUserId, buyerId)
    actAs(buyerId)
    const res = await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    expect(res.status).toBe(403)
  })

  it('REGRESSION: a block in the other direction is also refused', async () => {
    await blockUser(buyerId, coachUserId)
    actAs(buyerId)
    const res = await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    expect(res.status).toBe(403)
  })

  it('an unpublished or unknown coach handle is a 404', async () => {
    actAs(buyerId)
    expect((await route.POST(jsonReq({ body: 'x' }), ctx('no-such-coach'))).status).toBe(404)
    expect((await route.POST(jsonReq({ body: 'x' }), ctx(draftCoachHandle))).status).toBe(404)
  })

  it('rejects an empty or oversized body', async () => {
    actAs(buyerId)
    expect((await route.POST(jsonReq({ body: '   ' }), ctx(coachHandle))).status).toBe(400)
    expect((await route.POST(jsonReq({ body: 'x'.repeat(5001) }), ctx(coachHandle))).status).toBe(400)
  })

  it('records the first inbound time on the thread', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    const convo = await prisma.conversation.findFirst({
      where: { participants: { some: { userId: buyerId } } },
      select: { firstInboundAt: true, firstReplyAt: true },
    })
    expect(convo?.firstInboundAt).not.toBeNull()
    expect(convo?.firstReplyAt).toBeNull()
  })

  it('REGRESSION: a coach replying in her own inbox stamps the reply time', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    const convo = await prisma.conversation.findFirstOrThrow({
      where: { participants: { some: { userId: buyerId } } },
      select: { id: true },
    })
    actAs(coachUserId)
    const res = await route.POST(jsonReq({ body: 'yes, I do' }), ctx(coachHandle))
    expect(res.status).toBe(201)
    const after = await prisma.conversation.findUnique({
      where: { id: convo.id },
      select: { firstReplyAt: true },
    })
    expect(after?.firstReplyAt).not.toBeNull()
  })
})

describe('GET /api/coach/chat/[handle]', () => {
  it('returns the thread for a participant', async () => {
    actAs(buyerId)
    await route.POST(jsonReq({ body: 'hello' }), ctx(coachHandle))
    const res = await route.GET(new Request('http://coach.localhost/api'), ctx(coachHandle))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.messages.map((m: { body: string }) => m.body)).toEqual(['hello'])
    expect(typeof body.coachOnline).toBe('boolean')
  })

  it('returns an empty thread rather than 404 before the first message', async () => {
    actAs(otherBuyerId)
    const res = await route.GET(new Request('http://coach.localhost/api'), ctx(coachHandle))
    expect(res.status).toBe(200)
    expect((await res.json()).messages).toEqual([])
  })

  it('401 for a signed-out visitor', async () => {
    getServerSession.mockResolvedValue(null)
    const res = await route.GET(new Request('http://coach.localhost/api'), ctx(coachHandle))
    expect(res.status).toBe(401)
  })
})
```

Write the fixture helpers to match: a published coach with a `CoachProfile`, a DRAFT coach for the 404 case, and two buyers.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-chat-routes"`
Expected: FAIL -- cannot find the route module.

- [ ] **Step 3: Write the thread repository**

Create `src/lib/coach-chat/threads.ts`. Requirements, in the repo's established style:

- `openThread` resolves the handle to a **published** `CoachProfile` (unpublished is as good as nonexistent to a visitor), returns null otherwise. It finds an existing 1:1 conversation whose participants are exactly the buyer and the coach, and creates one with both `ConversationParticipant` rows when there is none. Creation runs in a `$transaction`.
- `postMessage` refuses when the sender is not a participant (returns null, which the route turns into 404). It writes the `Message`, bumps `Conversation.lastMessageAt`, and calls `recordThreadTiming` **inside the same transaction**, passing `senderIsCoach` computed from whether the sender is the coach participant.
- Block enforcement lives in the ROUTE, not here, so the repository stays a data layer -- but document that in a comment so the next reader does not assume it is covered.
- `listThreadMessages` returns the messages ordered by `createdAt` ascending, capped (default 100), selecting only `id`, `body`, `kind`, `senderId`, `createdAt`, `readAt`.

- [ ] **Step 4: Write the route**

Create `src/app/api/coach/chat/[handle]/route.ts`:

- `GET` -- `requireActor()`, resolve the coach, return `{ conversationId, messages, coachOnline }` where `coachOnline` comes from `isUserOnline(coachUserId)`. No thread yet is `{ conversationId: null, messages: [] }` with a 200, not a 404 -- a buyer who has not written yet is a normal state.
- `POST` -- `requireActor()`, `limitWrites(actor, 'coach-chat')`, `parseBody` with `z.object({ body: z.string().trim().min(1).max(5000) })`, then **`isBlockedEither(actorId, coachUserId)` -> 403** before any write, then `openThread`, then `postMessage`, then a best-effort `notify` to the other party linking to their inbox. Returns 201.
- Both: an unresolvable or unpublished handle is **404**.
- `requireActor` already returns 401 for a signed-out caller through `handle()`; confirm that rather than assuming, and if it does not, return 401 explicitly.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-chat-routes"`
Expected: PASS, 13 tests.

Run: `npx tsc --noEmit` and `npm run lint` -- both exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/coach-chat src/app/api/coach/chat __tests__/coach-chat-routes.integration.test.ts
git commit -m "feat(coach): the storefront chat API

Registration is enforced at the API, not by hiding a button, and Block is
honoured in both directions before any write. Reuses Conversation/Message
rather than adding a second messaging system, so a storefront enquiry lands in
the coach's existing inbox. An unpublished coach is a 404: to a visitor she
does not exist."
```

---

### Task 5: The storefront chatbox

**Files:**
- Modify: `src/components/coach/CoachProfileView.tsx` (`ContactCtaSection`)
- Create: `src/components/coach/storefront/StorefrontChat.tsx`
- Modify: `src/lib/coach-directory.ts` (carry `userId`, `online` and `responseMinutes` onto the listing)

**Interfaces:**
- Consumes: `isUserOnline` (Task 2), `coachResponseMinutes` (Task 3), the chat API (Task 4).
- Produces: nothing other tasks consume.

- [ ] **Step 1: Carry presence and response time onto the listing**

In `src/lib/coach-directory.ts`, add to `CoachListing`:

```ts
  /** The coach's own user id, so the storefront can ask about her presence. */
  userId: string
  online: boolean
  /** Median minutes to first reply, or null when below the floor. */
  responseMinutes: number | null
```

`toListing` is synchronous and must stay that way, so default `online: false` and `responseMinutes: null` there, and have `getCoachByHandle` fill them in after mapping -- it is already async. `getCoaches` leaves them at their defaults: a directory list does not need per-card presence, and `onlineSince` exists for when it does.

**Sample coaches:** `SAMPLE_COACHES` entries need the three new fields too. Give them a real-looking `userId` string, `online: false` and `responseMinutes: null`. They are development-only now, so do not invent a response time for them.

- [ ] **Step 2: Build the chatbox component**

Create `src/components/coach/storefront/StorefrontChat.tsx`, starting with `'use client'` -- it holds form state, and a dashboard component that does so without the directive renders blank in this repo.

Props: `{ handle: string; coachName: string; online: boolean; responseMinutes: number | null; signedIn: boolean }`.

Behaviour:

- **Signed out:** render the CTA button **"Chat with your coach before booking a session"** linking to the sign-in route with a return-to parameter, so the visitor lands back on this storefront rather than a dashboard. Look at how `src/app/coach/provider-dashboard/pricing` is reached after login (`/auth/o/login?callbackUrl=...`) and follow that pattern. Do not render a message box they cannot use.
- **Signed in:** render the thread (GET on mount) and a composer. On send, POST, append the returned message optimistically-but-honestly -- only after a 2xx -- and surface the response body's `error` string in a visible `role="alert"` region on failure. Never swallow a failed send.
- **Presence line:** "Online now" when `online`, otherwise "Usually replies in about N minutes" when `responseMinutes` is set, otherwise **nothing at all**. Do not render "Response time unknown" -- an absent number should be absent, not announced.
- Poll the GET every 20 seconds while the thread is open so a live reply appears, and stop polling on unmount.

Keep it small. This is an enquiry box, not a full messenger: no attachments, no typing indicators, no read receipts.

- [ ] **Step 3: Wire it into the section**

In `CoachProfileView.tsx`, replace `ContactCtaSection`'s body so it renders `settings.heading` / `settings.body` when present **and then** the chatbox, passing the coach's `handle`, `name`, `online` and `responseMinutes` from the listing. The section must still render when heading and body are empty -- unlike the other text sections, this one has content of its own.

`CoachProfileView` is a server component, so read the session there to pass `signedIn` down; follow how other server components in this repo read the session.

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit` -- exit 0.
Run: `npm run lint` -- exit 0.
Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-directory|coach-storefront|presence|response-time|coach-chat"`
Expected: all PASS. The `coach-directory` suites will fail first if you forgot the three new `SAMPLE_COACHES` fields -- that is the signal to fix them, not to loosen the type.

- [ ] **Step 5: Commit**

```bash
git add src/lib/coach-directory.ts src/components/coach/CoachProfileView.tsx src/components/coach/storefront/StorefrontChat.tsx
git commit -m "feat(coach): the storefront chatbox

CONTACT_CTA becomes a real enquiry box: chat sits ahead of booking, which is
the point -- it is how a coach closes a client. A signed-out visitor gets the
CTA and a return-to sign-in rather than a box they cannot use.

Presence shows only what is known: 'Online now', else a median response time
once there are enough threads, else nothing. An absent number is absent rather
than announced as unknown."
```

---

### Task 6: The dashboard heartbeat

**Files:**
- Create: `src/components/presence/PresenceHeartbeat.tsx`
- Modify: `src/app/coach/provider-dashboard/layout.tsx`

- [ ] **Step 1: Build the heartbeat component**

Create `src/components/presence/PresenceHeartbeat.tsx` with `'use client'`. It renders nothing (`return null`) and, on mount, POSTs to `/api/presence/heartbeat` immediately and then on an interval of **30 seconds** -- comfortably inside the 90-second window, so one dropped request never flickers a coach offline. Clear the interval on unmount. Swallow fetch errors silently: a failed heartbeat is not something to show a coach, and the worst case is she reads as offline.

Also skip the interval while `document.visibilityState === 'hidden'`, so a backgrounded tab does not keep a coach looking available all night. Send one immediately when the tab becomes visible again.

- [ ] **Step 2: Mount it in the coach portal layout**

In `src/app/coach/provider-dashboard/layout.tsx`, render `<PresenceHeartbeat />` inside the authenticated shell. That layout is already `'use client'`.

- [ ] **Step 3: Verify**

Run: `npx tsc --noEmit` and `npm run lint` -- both exit 0.
Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "presence"` -- PASS.

- [ ] **Step 4: Commit**

```bash
git add src/components/presence src/app/coach/provider-dashboard/layout.tsx
git commit -m "feat(coach): heartbeat from the open coach portal

30s interval inside a 90s window, so one dropped request does not flicker a
coach offline, and paused while the tab is hidden so a backgrounded tab does
not keep her looking available all night."
```

---

### Task 7: Verification and handoff

**Files:** none modified.

- [ ] **Step 1: Run every suite this plan touched, in isolation**

```bash
npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "presence|response-time|coach-chat|coach-directory|coach-storefront|residency"
```

Expected: all PASS. Record the suite and test counts.

- [ ] **Step 2: Confirm the gates**

Run: `npm run lint` -- **must be exit 0**, and unlike jest this one starts from zero, so any failure is yours.
Run: `npx tsc --noEmit` -- exit 0.
Run: `npm run db:check` -- no drift.

- [ ] **Step 3: Confirm ranking is unchanged**

Read `getCoaches` in `src/lib/coach-directory.ts` and confirm its `orderBy` is still `[{ isFeatured: 'desc' }, { ratingAverage: 'desc' }]` -- presence and response time are RECORDED by this plan and must not yet influence order. That is Slice 24, after the numbers exist. State in your report that you checked this.

- [ ] **Step 4: Report**

State plainly: which tasks landed, the suites and counts that pass, the lint and tsc results, anything skipped and why. Do not describe the work as complete if lint is non-zero.
