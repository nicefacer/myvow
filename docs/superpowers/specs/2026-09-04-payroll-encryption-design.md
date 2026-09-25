# Payroll Encryption, End-to-End

**Date:** 2026-09-04
**Status:** Approved, ready for implementation planning
**Scope:** The staff/payroll module's field encryption and its authorization. A
small feature + security fix, one focused plan.

## Problem

The payroll module handles employee bank details, tax information, and pay-slip
deductions — the most sensitive internal PII the platform holds — and it
handles them wrongly today:

- **The encryption is dead code.** `src/lib/payroll/payroll-service.ts` is the
  only place these fields are encrypted or decrypted, and nothing calls it.
- **The live routes store plaintext.** `POST /api/payroll` writes
  `deductions ?? {}` — a raw object — into the `deductions` column.
  `POST /api/staff` never accepts or encrypts `taxInfo`/`bankAccount` at all.
- **The columns are the wrong type for the crypto layer.** They are `String`
  (the legacy `iv:tag:data` form), which is active-generation-only: a future
  KEK/DEK rotation would have to re-seal them wholesale, unlike every other PHI
  column, which is versioned `Bytes`.
- **Two POST routes have no authorization.** `POST /api/staff` and
  `POST /api/payroll` check only `if (!session)`, so any authenticated user —
  a counselor, any registered account — can create staff and payroll records.
  The matching GET routes already require `ADMIN`/`SUPER_ADMIN`; the POSTs were
  missed.

The census on 2026-09-04 found **zero rows** — no staff, no payroll records, no
populated encrypted fields — so there is no data migration, only a schema and
code change.

## The constraint that shapes everything

**Bank/tax/deduction data is encrypted on write, never leaves the server, and
is written only by an admin.**

The admin UI (`admin/payroll`, `admin/staff`) fetches these lists but displays
none of the encrypted fields — confirmed: no component reads `taxInfo`,
`bankAccount`, or `deductions`. So the correct design is not "decrypt and
return" but "never send them to the client at all." They are sealed on write
and read back only server-side, if and when real payroll computation is wired.

## Design

### 1. Schema — three columns to versioned `Bytes`

- `Staff.taxInfo`: `String?` → `Bytes?`
- `Staff.bankAccount`: `String?` → `Bytes?`
- `PayrollRecord.deductions`: `String` → `Bytes`

No `keyVersion` column is added: the sealed bytes are self-describing (their
leading version byte selects the DEK generation), so payroll needs no separate
version column the way it also needs no entry in the cutover's `BYTE_COLUMNS`
list. Applied with `prisma migrate diff` + `prisma migrate deploy` (never
`migrate dev`, which fails non-interactively here). The migration is applied to
the dev and test databases as part of this work; it is a plain type change on
empty columns.

### 2. One crypto helper — `src/lib/payroll/crypto.ts`

The JSON-over-versioned-bytes convention stated once, so no route hand-rolls it:

```ts
import { encryptToBytes, decryptFromBytes } from '@/lib/encryption'

/** Seals a JSON-serialisable value under the active DEK. */
export function sealJson(value: unknown): Buffer {
  return encryptToBytes(JSON.stringify(value))
}

/** Opens a buffer sealed by sealJson. */
export function openJson<T>(sealed: Buffer): T {
  return JSON.parse(decryptFromBytes(sealed)) as T
}
```

These ride the envelope DEK the encryption layer already provides, so a future
KEK/DEK rotation covers payroll automatically — the original motivation for the
migration. `encryptToBytes`/`decryptFromBytes` throw before `initEncryption()`
runs, so the routes inherit the boot gate for free.

### 3. Write paths actually encrypt

- `POST /api/staff`: accept optional `taxInfo` and `bankAccount` in the body;
  store `taxInfo ? sealJson(taxInfo) : null` and likewise for `bankAccount`.
- `POST /api/payroll`: store `sealJson(deductions ?? {})` rather than the raw
  object.

### 4. Read paths keep the ciphertext server-side

- `GET /api/staff`: `select` the fields the list needs and **omit**
  `taxInfo`/`bankAccount`/`emergencyContact`. (Today `findMany` returns every
  scalar, which would ship encrypted blobs to the browser once the columns are
  populated.)
- `GET /api/payroll`: `select`/shape the response to **omit** `deductions`.

No decryption happens in either route, because nothing on the client displays
these values.

### 5. The dead orchestrator

`payroll-service.ts` is the only server-side *reader* of these fields
(`processPayroll` decrypts `taxInfo` to compute deductions, then stores an
encrypted result). It is unused. Rather than leave it wrong, it is refactored
onto `crypto.ts`'s `sealJson`/`openJson` so it is correct if wired later. This
spec does **not** decide whether payroll should compute deductions from the
stored `taxInfo` or accept them from the admin (the current route accepts them)
— that is a product decision recorded as a follow-up, not made here.

### 6. Authorization fix

`POST /api/staff` and `POST /api/payroll` gain the same guard their GET
siblings already have:

```ts
const user = session.user as any
if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}
```

This is a real privilege-escalation fix, in scope because the change already
rewrites these handlers.

## Testing

- **`__tests__/payroll-crypto.test.ts`** (unit): `sealJson`→`openJson`
  round-trips an object; the sealed value is a `Buffer` whose bytes are not the
  plaintext; `openJson` on a tampered buffer throws (inherited GCM). Runs under
  the jest setup that initialises the DEK.
- **`__tests__/payroll-routes.integration.test.ts`** (node env, `myvow_test`):
  - `POST /api/staff` and `POST /api/payroll` as a non-admin → 403; as an admin
    → 201.
  - After an admin `POST /api/staff` with `taxInfo`/`bankAccount`, the row's
    columns are non-null `Bytes` and `openJson` returns the original — proving
    the field is genuinely encrypted, not plaintext.
  - After an admin `POST /api/payroll`, `deductions` is `Bytes` and decrypts to
    the submitted object.
  - `GET /api/staff` and `GET /api/payroll` responses contain none of the
    encrypted fields.
  - Follows the shared-DB discipline: hermetic where it aggregates, serial
    jest.

## Out of scope

Whether payroll computes deductions from `taxInfo` or accepts them from the
admin (a product decision); a staff-facing view of one's own pay slip; any
change to `calculations.ts`; and the `emergencyContact` field, which is not
encrypted today and is not PHI of the same weight — left as-is beyond being
omitted from the GET response.

## Consequences

Employee bank and tax data becomes genuinely encrypted at rest under the same
versioned envelope as the rest of the platform's PHI, written only by an admin,
and never transmitted to any browser. The privilege-escalation hole on the two
POST routes closes. The dead orchestrator stops being a landmine (correct
crypto, even while unwired). Nothing user-facing changes; this is internal HR
hardening.
