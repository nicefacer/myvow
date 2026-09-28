# Slice 12 -- Client dashboard fixes

Part of the Phase 2 roadmap (2026-09-28-phase-2-roadmap.md). One PR.

## Weekly Check-In (Private journal)
- The "Start Progress Check-In" button now opens a form: five 1-5 self-ratings
  (emotional stability, boundary consistency, communication, prayer and
  scripture, hope) plus an optional private note.
- One check-in per member per week (`weekly_check_ins`, unique on
  userId+weekStart, weekStart = Monday UTC). Saving again the same week updates it.
- Owner-only Postgres RLS (policy `weekly_check_ins_owner`, ENABLE + FORCE),
  read/written only through `withRls`. DB CHECKs enforce score range and Monday.
- The note is sealed with the PHI key (`encryptToBytes`); it is included,
  opened, in the member's own data export and never sent to the model.
- ChatRestore: in personal-support exchanges the last four weeks of scores
  (scores only) are added to the system prompt so guidance reflects them.
- Summary card shows this week's scores, trend arrows vs the previous week and
  an 8-week bar strip.

## Community rename
"ChatRestore Safe Community" -> "Myvow Safe Community".

## Events removed from the member dashboard
Nav item removed; `/client/dashboard/events` redirects to the public `/events`.
Checkout default return URLs for event tickets and listing fees point at `/events`.

## Settings: Orders -> Transaction log
`src/lib/member-transactions.ts` merges the member's shop orders, ChatRestore
payments, coaching sessions (package-drawn sessions excluded to avoid double
counting), coaching packages, course purchases, paid event tickets and wallet
ledger (via withRls) into one newest-first list. Settings shows the latest 10;
`/client/dashboard/settings/transactions` shows up to 200 with completed spend
per currency.

## Upgrade prominence
Sidebar upgrade is now a gradient card at the top of the sidebar; the mobile
header gets an Upgrade pill (and, previously missing, a working mobile nav
menu). Client overview shows "Upgrade now" beside the plan badge and a banner
for FREE members.

## Security: /api/media
The admin media library route was open to any signed-in user and trusted the
`folder` field (path traversal out of public/uploads) and the uploaded file
name's extension (HTML could be stored and served from public/ under an image
MIME). Now: staff-only (STAFF/ADMIN/SUPER_ADMIN), folder allow-listed
(`isSafeFolder`), bytes must match the declared type (magic-byte sniff), the
stored extension comes from the detected type, listing is paged with a bound.

## Tests
weekly-check-in, weekly-check-in-ui, member-transactions, media-library-route,
portal-shell; account-export updated; RLS cases added to
postgres-rls-phase1.integration (CI with real engines; policies also verified
manually with psql as myvow_app).
