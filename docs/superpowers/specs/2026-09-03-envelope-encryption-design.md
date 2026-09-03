# Envelope Encryption and Azure Key Vault

**Date:** 2026-09-03
**Status:** Approved, ready for implementation planning
**Scope:** Spec 2 of 3. The PHI cryptography layer and the Key Vault that will
hold its master key. No deployment — Terraform is written and validated, never
applied, per the standing "nothing deploys until MVP" decision.

Sequenced after Spec 1 (Stripe, merged) and before Spec 3 (de-Vercel, Contabo
deployment). Spec 3 consumes this: the Key Vault firewall rule needs Contabo's
static IP, and the service-principal certificate lives on the Contabo host.

## Problem

Every PHI value on the platform is sealed with one key, read once at module
load:

```ts
// src/lib/encryption.ts
const KEY = Buffer.from(process.env.ENCRYPTION_KEY || '', 'hex')
```

That single line is the liability. It means:

- **No rotation path.** Rotating `ENCRYPTION_KEY` after data is sealed makes
  every existing row permanently unreadable. `scripts/generate-production-keys.ts`
  says as much in its own header. So in practice the key never rotates.
- **No separation of duties.** Whoever can read the env var can decrypt every
  identity, chat message, case note, and safety event on the platform. There is
  no "can wrap, cannot decrypt" tier.
- **No audit trail.** Nothing records that the key was accessed. HIPAA
  §164.312(b) requires audit controls over PHI access; a static env var has
  none.
- **The key lives wherever the app lives**, in plaintext, for the life of the
  deployment.

The fix is envelope encryption: a Key-Encryption Key (KEK) wraps a
Data-Encryption Key (DEK); the DEK does the actual AES-256-GCM; the KEK lives
in a vault that logs every use and can revoke access without re-encrypting
data.

### What already exists that makes this tractable

`keyVersion` is declared on every PHI-bearing table (`schema.prisma`), and
every one of the twelve `encryptToBytes` consumers already writes
`PHI_KEY_VERSION`. That column is the seam: it selects which DEK generation
decrypts a row. The migration to envelope encryption is therefore a key-source
change plus a re-seal, not a schema change.

### The two crypto surfaces (both must be covered)

- **`encryptToBytes` / `decryptFromBytes`** — `bytea` PHI, the main path,
  twelve consumers (`identity.ts`, `ai-chat-crypto.ts`, `safety.ts`,
  `courses/completion.ts`, `sermons/*`, several dispute/answer routes).
- **`encryptData` / `decryptData`** — the legacy `iv:tag:data` string form, used
  only by `payroll-service.ts` for tax info, bank account and deductions.

Both read the same module-level `KEY`. Both must route through the DEK, or the
payroll path silently keeps a second static-key dependency.

`hashData` (SHA-256 pepper) and `blindIndex` (HMAC lookup) are NOT affected —
they are keyed hashes, not reversible encryption, and their key-separation
story is already correct.

## The constraint that shapes everything

**The application never holds the master key, and the row-crypto API stays
synchronous.**

The KEK is wrap-only. The application unwraps the DEK once at boot, holds the
raw DEK in process memory, and does all row crypto locally. The master (KEK)
material never leaves the vault; only a wrapped DEK crosses the boundary, once
per process lifetime.

Synchronous row crypto is a hard requirement, not a preference: `encryptToBytes`
and `decryptFromBytes` have twelve-plus synchronous call sites. Making them
async would ripple `await` through every consumer and its callers. Instead, all
asynchrony is isolated to a single boot-time `initEncryption()`; the row-crypto
functions read a cached DEK synchronously and throw a loud, specific error if
called before init.

## Design

### Components — new `src/lib/crypto/`

Each file has one responsibility and a testable boundary.

**`kek-provider.ts`** — the seam.

```ts
export interface KekProvider {
  /** Wrap a raw DEK. Returns opaque wrapped bytes to store. */
  wrapDek(dek: Buffer): Promise<Buffer>
  /** Unwrap a stored wrapped DEK back to raw key bytes. */
  unwrapDek(wrapped: Buffer): Promise<Buffer>
  /** For logs and the wrapped-DEK envelope; never the key material. */
  readonly keyId: string
}
```

Async because the Azure implementation is a network call. The env
implementation satisfies it with resolved promises.

**`env-kek.ts`** — today's provider.

The KEK is a 32-byte value from `PHI_KEK` (hex), separate from any DEK. Wrapping
is local AES-256-GCM over the DEK bytes (`iv | tag | ciphertext`), the same
primitive the row layer uses, applied one level up. Local and synchronous under
the async signature. This is a real KEK with a real wrap step — not a passthrough
— so the envelope model is exercised end to end before Azure is ever involved.

**`azure-kek.ts`** — the drop-in, written now, unwired.

Implements `KekProvider` against Azure Key Vault `wrapKey`/`unwrapKey`
(`@azure/keyvault-keys`) with `@azure/identity` client-certificate credentials
(service principal + cert — a Contabo-hosted app cannot use Managed Identity).
`@azure/*` is imported dynamically inside the methods so that when the env
provider is selected, neither package loads at runtime and the default build
path never touches Azure. Carries a header comment in the manner of
`stripe-gateway.ts`: **NOT verified against a live vault — this repo has no
Azure credentials.** Its unit test mocks the Azure SDK and asserts request
shape only.

**`data-key.ts`** — the DEK cache and the boot gate.

```ts
export async function initEncryption(provider?: KekProvider): Promise<void>
export function activeDek(): Buffer          // for encryption; throws if uninit
export function dekForVersion(v: number): Buffer  // for decryption; throws if unknown
export function isInitialized(): boolean
```

`initEncryption` reads the wrapped-DEK envelope (below), unwraps every generation
it contains via the KEK provider, and caches raw DEKs by version. `activeDek`
returns the newest generation; `dekForVersion` returns the one a given row was
sealed under. Both are synchronous cache reads. Calling either before
`initEncryption` throws `Error('encryption not initialized — initEncryption() must run at boot')`.

**`kek-factory.ts`** — provider selection.

Reads `PHI_KEK_PROVIDER` (`env` | `azure`, default `env`) and returns the
matching `KekProvider`. The one place that names Azure, so selecting it later is
a one-env-var change with no code edit.

### The wrapped-DEK envelope

The active DEK is generated once, wrapped by the KEK, and stored as a small JSON
envelope in `WRAPPED_DEK` (base64) — an env var today, a Key Vault *secret*
later (secrets and keys are different Key Vault primitives; the KEK is a key,
the wrapped DEK is a secret sealed by that key):

```json
{ "activeVersion": 2, "keys": { "2": "<base64 wrapped dek>" } }
```

A map, not a single value, so a future rotation adds version 3 while version 2
stays decryptable. `keyVersion` on a row indexes this map. This mirrors the
`PlatformFeeSetting` discipline from the escrow work: never destroy the old
generation, add a new one beside it.

### `encryption.ts` changes

`encryptToBytes` and `encryptData` seal with `activeDek()`. `decryptFromBytes`
opens with `dekForVersion(keyVersion)` — the byte path carries its version on
the row.

The legacy string path (`decryptData`) has **no version column**, so it is
defined to always use the active generation, and this is stated as an explicit
constraint rather than left implicit: string-path values are sealed under, and
read with, the active DEK only. It follows that a future DEK rotation must
re-seal the payroll columns wholesale in the same transaction that advances the
active generation — there is no per-row version to fall back on. This is
acceptable because payroll is the sole string-path consumer and its row count is
tiny, but it is a real limitation. Migrating payroll onto the versioned byte
path is noted as a future cleanup, out of scope here.

`PHI_KEY_VERSION` becomes `2` (the envelope generation). Signatures are
otherwise unchanged; no consumer edits.

### Boot

New `src/instrumentation.ts`:

```ts
export async function register() {
  const { initEncryption } = await import('@/lib/crypto/data-key')
  await initEncryption()
}
```

Next 15 runs `register()` once at server start. On Contabo's persistent
`output: standalone` server this is a real, single boot point. `jest.setup.ts`
calls `initEncryption()` so tests have a live DEK.

### Migration — clean cutover, pre-launch

The census on 2026-09-03 found 16 sealed rows, all seed data. So: no dual-read,
no legacy branch. `scripts/cutover-envelope.ts`:

1. Generate DEK generation 2, wrap it with the active KEK, write the envelope.
2. For every PHI table and the payroll columns, decrypt each row with the OLD
   static key and re-seal with DEK v2, stamping `keyVersion = 2`.
3. **Refuse to run if any row cannot be decrypted with the old key** — "still
   pre-launch, still only seed data" is verified at run time, never assumed. A
   row it cannot open means real data arrived, and the operator must choose a
   dual-read migration instead of a clean cutover.

`npm run phi:keys` is extended to also emit a fresh `PHI_KEK` and an initial
wrapped-DEK envelope, with the same transport-only, copy-to-secret-manager,
then-delete discipline the script already documents.

### Terraform — `infra/keyvault/`, validated never applied

Corrects every defect in the configuration that motivated this spec. Each fix
carries an inline comment naming what it replaced.

- **Standard SKU**, per the approved cost decision (~$0.03/mo). Not Premium.
- **`enable_rbac_authorization = true`** — RBAC role assignments, not the legacy
  `access_policy` block, which is being retired.
- A **service principal + client certificate** for the Contabo runtime (not
  Managed Identity, which is Azure-compute only), granted only *Key Wrap* /
  *Key Unwrap* on the one key — never *Decrypt* on arbitrary data, never
  *Purge*.
- A **Log Analytics workspace + diagnostic setting** sending `AuditEvent` logs,
  because Key Vault access logging is off by default and §164.312(b) requires it.
- **`network_acls`** with `default_action = "Deny"` and the Contabo egress IP as
  a `variable` (`contabo_egress_cidr`) — achievable precisely because the app
  moves off Vercel's rotating IPs to a static Contabo address.
- **`purge_protection_enabled = true`** WITHOUT any `Purge` permission granted —
  the two are contradictory; the pasted config granted both.
- **`azurerm_key_vault_key`** as an `RSA` (or `RSA-HSM`-off, since Standard)
  wrapping key with `key_opts = ["wrapKey","unwrapKey"]` only, and a
  `depends_on` on the role assignment so the key create cannot race ahead of the
  permission that authorizes it. The pasted config's `RSA-HSM 3072` "for
  row-level AES" was a category error — RSA wraps a key, it does not do row
  cryptography.
- `required_providers` pinned, a declared `resource_group`, and no reference to
  the invalid `azurerm_key_vault_key_db_master_key.id` output (a syntax error in
  the pasted config); the output uses `.versionless_id`.

A `README.md` states plainly: `terraform validate` runs in CI; `apply` waits for
Spec 3, a real Azure subscription, an Entra tenant, and an issued SP
certificate.

## Testing

- **`env-kek.test.ts`** — wrap then unwrap returns the original DEK; a tampered
  wrapped blob fails the GCM tag; a wrong KEK fails to unwrap.
- **`data-key.test.ts`** — `initEncryption` populates the cache; `activeDek`
  returns the active generation; `dekForVersion` returns the right generation
  and throws on an unknown version; both throw before init; `isInitialized`
  tracks state.
- **`encryption.test.ts`** (extended) — round-trip through the DEK for both the
  byte and string surfaces; a value sealed under v2 decrypts, and a value
  stamped with an unknown version throws rather than returning garbage.
- **`azure-kek.test.ts`** — with `@azure/*` mocked, `wrapDek`/`unwrapDek` issue
  the expected vault calls with the configured key id; no network.
- **`cutover-envelope.test.ts`** — a dry run re-seals seed rows and bumps
  `keyVersion`; **the refusal path is asserted** — given a row it cannot decrypt
  with the old key, the script aborts and writes nothing.
- **boot gate** — a test that a row-crypto call before `initEncryption` throws
  the specific "not initialized" error.
- **`terraform validate`** in CI over `infra/keyvault/`.

Integration tests that touch the database run under `myvow_test` and, per the
known shared-DB race, with `--runInBand`.

## Out of scope

Applying the Terraform; provisioning the Azure subscription, tenant, or SP
certificate; the Contabo deployment itself (Spec 3); rotating the existing dev
`ENCRYPTION_KEY` in anyone's real environment; and `hashData`/`blindIndex`,
whose key handling is already correct.

## Consequences

Stated as plainly as in Spec 1, because this is a security control and
overclaiming one is its own liability.

This replaces one permanent, unrotatable master key with a wrap-only KEK: it can
rotate (add a DEK generation), it can be revoked at the vault without touching
data, and every use of it is logged. The DEK generations live in an envelope
beside the data, each openable only by the KEK.

It does **not** achieve zero secrets on disk. The Contabo host must hold the
service-principal certificate to authenticate to the vault. That is one
rotatable, revocable, audit-logged credential in place of a permanent master
key — a real improvement, and not the same thing as nothing. Until Spec 3
provisions the vault, the selected provider is `env`, which keeps the KEK in an
env var: better than today (a real KEK/DEK split with a rotation path and a
drop-in seam) but not yet the vault-backed end state.
