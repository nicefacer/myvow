# Slice 15a — Groups formation & directory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox syntax.

**Goal:** Replace instant group creation with a paid (STANDER+) leader application → admin approval → group goes live in a public 50-state directory linked from the footer.

**Architecture:** New `GroupApplication` model + directory columns on `Group`; `src/lib/groups/*` domain (validation, states constant, approval); application + admin + directory route handlers; admin review page + public directory page + footer link. Reuses `requireFeature` (plans), `requireAdmin`, the object-store-free directory (discovery only).

**Tech Stack:** Next.js 15 route handlers + server components, Prisma/Postgres, Jest.

## Global Constraints
- Paid gate via `requireFeature('community_groups')` after flipping it to `STANDER` in plans.ts — no hard-coded tier checks in feature code.
- ZIP-5 is attestation + count only; no member PII collected.
- US states from a single constant module (50 + DC + `ONLINE`); state stored as 2-letter code or `ONLINE`.
- Admin routes fail closed (403 non-admin); application routes 401 signed-out; plain ASCII.
- Migration hand-written (migrate diff shape, strip pgvector DROP INDEX), residency-classified, applied to BOTH test and dev DBs via `prisma migrate deploy`.
- Don't run a second dev server; `prisma migrate dev` is forbidden (use diff+deploy).

---

## Task 1: Schema, migration, plan gate, states constant

**Files:** Modify `prisma/schema.prisma`, `src/lib/plans.ts`, `src/lib/residency/classification.ts`; Create `prisma/migrations/20260929120000_group_formation/migration.sql`, `src/lib/groups/us-states.ts`; Test `__tests__/groups-formation-schema.integration.test.ts`, `__tests__/groups-us-states.test.ts`.

**Produces:** `GroupApplication` model + `GroupMode`/`GroupApplicationStatus` enums; `Group` directory columns (`state`,`zip`,`contactInfo`,`meetingSchedule`,`mode`,`programActivities`); `US_STATES` (array of {code,name} incl. DC) + `isValidGroupState(s)` (a state code or 'ONLINE') in us-states.ts; `community_groups: 'STANDER'` in plans.ts.

- [ ] Step 1: Edit schema (per spec's Migration + model sections) — add the enums, `GroupApplication` (with `CHECK attestedMemberCount >= 5`), and the six `Group` columns; add back-relations on `User` (`groupApplications`, `groupApplicationsReviewed`).
- [ ] Step 2: `us-states.ts` — the 50 states + DC as `{code,name}`, `isValidGroupState(s: string): boolean` (uppercase code in the set OR `'ONLINE'`). Write `groups-us-states.test.ts` first (valid CA/DC/ONLINE, invalid 'ZZ'/'' /lowercase-normalized), RED→GREEN.
- [ ] Step 3: `plans.ts` — change `community_groups: 'FREE'` to `'STANDER'`.
- [ ] Step 4: Generate migration via `prisma migrate diff --from-migrations ... --shadow-database-url <scratch> --script`; strip any pgvector DROP INDEX; ensure the CHECK is present. Classify `GroupApplication` in residency (same class as other community-adjacent user data — check how `groups`/`group_memberships` are classified and match).
- [ ] Step 5: Apply to test DB (`npm run test:db:reset`) and dev DB (`npx prisma migrate deploy`); `npm run db:check` no drift.
- [ ] Step 6: Integration test: create a GroupApplication row (all fields), read it back; assert the CHECK rejects count < 5; assert Group accepts the new columns. Run scoped + `npx tsc --noEmit`.
- [ ] Step 7: Commit `feat(groups): schema/migration for applications + directory; gate groups to STANDER`.

---

## Task 2: Application domain + API (replaces instant create)

**Files:** Create `src/lib/groups/applications.ts`, `src/app/api/groups/applications/route.ts`; Modify `src/app/api/groups/route.ts` (POST now directs to apply); Test `__tests__/groups-applications.integration.test.ts`, `__tests__/groups-application-validation.test.ts`.

**Consumes:** T1 schema, `isValidGroupState`, plan-gate helper. **Produces:** `validateApplicationInput(input)` (pure zod-based: attestation===true, count>=5, >=1 activity from the fixed set, valid state, mode/address consistency — ONLINE needs no address, OFFLINE needs address); `createGroupApplication(userId, input)`; `listMyApplications(userId)`.

- [ ] Step 1: Write `groups-application-validation.test.ts` (RED): rejects attestation false, count 4, empty activities, bad activity, invalid state, OFFLINE without address; accepts a valid ONLINE and a valid OFFLINE payload.
- [ ] Step 2: Implement `validateApplicationInput` + `createGroupApplication`/`listMyApplications` in `applications.ts`.
- [ ] Step 3: `POST /api/groups/applications` — resolve session (401 if none), enforce `requireFeature('community_groups')` (FREE → 402/403 upgrade response, match the repo's existing gate response), validate, create PENDING; `GET` → caller's applications. Read an existing `requireFeature` usage to match the response shape.
- [ ] Step 4: Modify `POST /api/groups`: remove instant creation; return 409 `{ error, applyAt: '/api/groups/applications' }`. Leave GET/join/leave/posts untouched.
- [ ] Step 5: Integration test (real DB): FREE user POST application → denied; STANDER user → PENDING created; GET lists it; old `POST /api/groups` no longer creates a group. RED→GREEN, `tsc`.
- [ ] Step 6: Commit `feat(groups): paid leader application replaces instant create`.

---

## Task 3: Admin approval (API + page + nav)

**Files:** Create `src/app/api/admin/group-applications/route.ts`, `.../[id]/route.ts`, `src/app/admin/group-applications/page.tsx` (+ client table), Modify admin nav (`src/app/admin/layout.tsx`); Test `__tests__/groups-approval.integration.test.ts`, `__tests__/groups-approval-admin-ui.test.tsx`.

**Consumes:** T1/T2. **Produces:** `approveApplication(adminId, appId)` (txn: create Group owner=applicant, isListed=true, copy directory fields, OWNER membership, set app status+createdGroupId) and `rejectApplication(adminId, appId, note)` in `applications.ts`; ADMIN-gated routes.

- [ ] Step 1: Integration test (RED): admin approve → Group created (owner membership present, isListed true, state/zip/mode/activities copied), app APPROVED + createdGroupId set; approving twice is idempotent/guarded; reject → REJECTED + note, no group; non-admin → 403.
- [ ] Step 2: Implement `approveApplication`/`rejectApplication` (compare-and-set on PENDING to avoid double-approve).
- [ ] Step 3: Routes: `GET` list (requireAdmin), `PATCH /[id]` `{action:'approve'|'reject', note?}`. Match existing admin route pattern.
- [ ] Step 4: Admin page + client table (list PENDING/all, approve/reject with note), add "Group Applications" to admin nav. jsdom test asserts approve PATCH payload.
- [ ] Step 5: Run scoped tests + `tsc`. Commit `feat(groups): admin group-application review + approval`.

---

## Task 4: Public 50-state directory + footer link

**Files:** Create `src/app/api/groups/directory/route.ts`, `src/app/groups/directory/page.tsx` (+ client state selector if needed); Modify the shared footer; Test `__tests__/groups-directory.integration.test.ts`, `__tests__/groups-directory-ui.test.tsx`.

**Consumes:** T1/T3. **Produces:** `GET /api/groups/directory?state=XX` → approved listed groups (name, description, memberCount, contactInfo, meetingSchedule, mode, programActivities, state), filterable by state incl. `ONLINE`; no member content.

- [ ] Step 1: Integration test (RED): two approved groups in different states + one ONLINE; `?state=CA` returns only CA; `?state=ONLINE` returns the online one; no `state` returns all listed; unlisted/rejected excluded; no post/member content leaked in the payload.
- [ ] Step 2: Implement the route (public, no auth; select only discovery fields).
- [ ] Step 3: Public page `/groups/directory` (server component) with a state selector (the US_STATES constant) rendering the groups; find the shared footer component (grep `Footer`) and add a "Group Directory" link to it.
- [ ] Step 4: jsdom test: directory page renders groups for a state; footer contains the directory link. Run scoped tests + `tsc`.
- [ ] Step 5: Commit `feat(groups): public 50-state directory + footer link`.

---

## Final verification
- [ ] `npx jest groups --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` green; `npx tsc --noEmit` clean; `npm run db:check` no drift; migrations applied to dev DB.
- [ ] Do NOT push; controller merges to main.

## Spec coverage
Paid gate (T1 plans + T2 enforce), application replaces instant create (T2), admin approval creates listed group (T3), 50-state directory + footer (T4), attestation-only ZIP-5 (T2 validation), migration+residency+both-DBs (T1). 15b/15c out of scope.
