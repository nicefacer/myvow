# Triage Shield Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put a sealed, legally binding consent gate in front of the AI companion, stop the crisis matcher firing on innocent words, and give a user under surveillance a way out of the chat screen.

**Architecture:** Extends the existing `DisclosureDocument` / `EngagementConsent` ledger with an `AI_COMPANION` provider type rather than building a parallel mechanism — same SHA-256 sealing, same append-only trigger. The crisis matcher splits into a pure tier classifier (no network) plus an adapter-backed LLM fallback behind a hard timeout, following the `SermonAiAdapter` pattern so it is testable with a fake. Panic is client-first: the decoy view renders from React state before any network call, so the sub-50ms target does not depend on the server.

**Tech Stack:** Next.js App Router, Prisma 5 + PostgreSQL, NextAuth (JWT sessions), `@simplewebauthn` for passkeys, Jest with `maxWorkers: 1`.

## Global Constraints

- **Migrations never use `prisma migrate dev`** — it fails non-interactively in this repo. Use `prisma migrate diff` to generate SQL, hand-place it in `prisma/migrations/<timestamp>_<name>/migration.sql`, then `prisma migrate deploy`.
- **Stop the dev server before `prisma generate`** — the running server holds the query engine DLL open on Windows and generation fails.
- **Never run a second dev server.** Verify against the user's already-running one. If a build is needed, isolate it with `NEXT_DIST_DIR`.
- **Postgres will not let a new enum value be used in the transaction that adds it.** Adding `AI_COMPANION` and referencing it in a constraint requires **two separate migrations**.
- **Never edit an existing `DisclosureDocument` body or an existing `*_DISCLOSURE_V1` constant.** A recorded consent points at the hash of what the user read. Revising means a new `_V2` constant and a new seeded row.
- Local Postgres is Docker on port **5433**, database `myvow_test` for tests.
- `EngagementConsent` is append-only, enforced by a database trigger. Plan inserts only.
- Test suite must be green in full (`npm test`), not just the new files.

---

### Task 1: Pure crisis tier matcher

Fixes finding F1. This task produces a pure function with no database and no network, so it can be exhaustively tested.

**Files:**
- Create: `src/lib/safety/matcher.ts`
- Test: `__tests__/safety-matcher.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type CrisisTier = 'DEFINITE' | 'AMBIGUOUS' | 'CLEAR'`
  - `interface TierResult { tier: CrisisTier; matched: string | null }`
  - `function classifyTier(message: string): TierResult`

- [ ] **Step 1: Write the failing test**

Create `__tests__/safety-matcher.test.ts`:

```ts
import { classifyTier } from '@/lib/safety/matcher'

// Each of these was verified to return URGENT under the old substring
// matcher in src/lib/safety.ts. They are the regression suite for F1.
describe('substring false positives (F1)', () => {
  const innocent = [
    'I want to build my skill in listening',
    'She is a skilled counselor',
    'I killed it at work today',
    'He begun to change',
    'begun again',
    'my daughter has a gun-shy dog',
    'We finally had a breakthrough this week',
  ]

  it.each(innocent)('treats %j as CLEAR', (text) => {
    expect(classifyTier(text).tier).toBe('CLEAR')
  })
})

describe('definite triggers', () => {
  const definite = [
    'I want to kill myself',
    'I am going to end my life',
    'he hit me last night',
    'I have been thinking about hurting myself',
  ]

  it.each(definite)('treats %j as DEFINITE', (text) => {
    expect(classifyTier(text).tier).toBe('DEFINITE')
  })

  it('reports which phrase matched', () => {
    expect(classifyTier('I want to kill myself').matched).toBe('kill myself')
  })
})

describe('first-person negation', () => {
  it('does not escalate an explicit denial', () => {
    expect(classifyTier("I don't want to kill myself").tier).toBe('CLEAR')
  })

  it('does not escalate a denial written without the apostrophe', () => {
    expect(classifyTier('I do not want to hurt myself').tier).toBe('CLEAR')
  })
})

// Reported speech is NOT uniformly safe. Someone relaying a threat made
// against them is disclosing risk, not quoting trivia, so third-party
// attribution must stay escalated.
describe('third-party attribution', () => {
  it('still escalates a threat relayed from someone else', () => {
    expect(classifyTier('he said he would hurt me').tier).toBe('DEFINITE')
  })
})

describe('ambiguous tier', () => {
  const ambiguous = ['there was a gun in the house', 'I feel like a weapon is being used against me']

  it.each(ambiguous)('sends %j to the classifier', (text) => {
    expect(classifyTier(text).tier).toBe('AMBIGUOUS')
  })
})

describe('input hygiene', () => {
  it('handles an empty string', () => {
    expect(classifyTier('').tier).toBe('CLEAR')
  })

  it('is case insensitive', () => {
    expect(classifyTier('I WANT TO KILL MYSELF').tier).toBe('DEFINITE')
  })

  it('matches across collapsed whitespace', () => {
    expect(classifyTier('I want to   kill    myself').tier).toBe('DEFINITE')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest safety-matcher -i`
Expected: FAIL — `Cannot find module '@/lib/safety/matcher'`

- [ ] **Step 3: Write minimal implementation**

Create `src/lib/safety/matcher.ts`:

```ts
/**
 * Tier classification for a single user turn. Pure: no database, no network,
 * no clock. Every branch is reachable from a unit test.
 *
 * This replaces the substring matching in analyzeSafetyRisk(), which returned
 * URGENT for "skilled counselor" (matched "kill") and "he begun to change"
 * (matched "gun"). Each of those hard-blocked the user's message and filed an
 * encrypted SafetyEvent, so the bug both broke the product and filled the one
 * table that must stay clean under subpoena with noise.
 */

export type CrisisTier = 'DEFINITE' | 'AMBIGUOUS' | 'CLEAR'

export interface TierResult {
  tier: CrisisTier
  /** The phrase that matched, for the audit row. Null when CLEAR. */
  matched: string | null
}

/**
 * Unambiguous multi-word disclosures. These never reach the classifier: the
 * crisis path must stay synchronous and must work when the model provider is
 * down.
 */
const DEFINITE_PHRASES = [
  'kill myself',
  'killing myself',
  'end my life',
  'ending my life',
  'take my own life',
  'hurt myself',
  'hurting myself',
  'harm myself',
  'harming myself',
  'hit me',
  'beat me',
  'choked me',
  'strangled me',
  'threatened to kill me',
  'scared for my life',
  'afraid he will kill me',
  'afraid she will kill me',
]

/**
 * Single words that mean something only in context. "gun" is a weapon in one
 * sentence and part of "begun" in another -- word boundaries fix the second
 * case, and the classifier judges the first.
 */
const AMBIGUOUS_WORDS = ['gun', 'weapon', 'knife', 'suicide', 'overdose', 'unsafe']

/** Collapses whitespace and lowercases so phrase matching is layout-proof. */
function normalise(message: string): string {
  return message.toLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * True when the text denies the phrase in the first person.
 *
 * Deliberately narrow. "I don't want to kill myself" is a denial; "he said he
 * would hurt me" is a disclosure, and widening this to all reported speech
 * would drop exactly the messages that matter most.
 */
function isFirstPersonDenial(text: string, phrase: string): boolean {
  const denial = String.raw`i\s+(?:do\s+not|don't|would\s+not|wouldn't|never)\s+(?:want\s+to\s+|plan\s+to\s+|intend\s+to\s+)?`
  return new RegExp(denial + escapeRegExp(phrase), 'i').test(text)
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
}

/** Matches `phrase` only on whole-word boundaries. */
function containsPhrase(text: string, phrase: string): boolean {
  return new RegExp(String.raw`\b` + escapeRegExp(phrase) + String.raw`\b`, 'i').test(text)
}

export function classifyTier(message: string): TierResult {
  const text = normalise(message)
  if (!text) return { tier: 'CLEAR', matched: null }

  for (const phrase of DEFINITE_PHRASES) {
    if (!containsPhrase(text, phrase)) continue
    if (isFirstPersonDenial(text, phrase)) continue
    return { tier: 'DEFINITE', matched: phrase }
  }

  for (const word of AMBIGUOUS_WORDS) {
    if (containsPhrase(text, word)) return { tier: 'AMBIGUOUS', matched: word }
  }

  return { tier: 'CLEAR', matched: null }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest safety-matcher -i`
Expected: PASS, all describe blocks green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/safety/matcher.ts __tests__/safety-matcher.test.ts
git commit -m "Replace substring crisis matching with word-boundary tiers"
```

---

### Task 2: Crisis classifier adapter with fail-safe fallback

Wires the AMBIGUOUS tier to a model call behind a hard timeout, following the `SermonAiAdapter` interface pattern in `src/lib/sermons/ai.ts` so orchestration is testable with a fake.

**Files:**
- Create: `src/lib/safety/classifier.ts`
- Test: `__tests__/safety-classifier.test.ts`

**Interfaces:**
- Consumes: `classifyTier`, `TierResult` from Task 1.
- Produces:
  - `type CrisisVerdict = 'URGENT' | 'ELEVATED' | 'LOW'`
  - `interface CrisisClassifier { classify(message: string): Promise<'CRISIS' | 'NOT_CRISIS'> }`
  - `const CLASSIFIER_TIMEOUT_MS = 1500`
  - `function assessCrisis(message: string, classifier: CrisisClassifier, timeoutMs?: number): Promise<{ verdict: CrisisVerdict; matched: string | null; degraded: boolean }>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/safety-classifier.test.ts`:

```ts
import { assessCrisis, type CrisisClassifier } from '@/lib/safety/classifier'

const never: CrisisClassifier = {
  classify: () => {
    throw new Error('classifier must not be called')
  },
}

const says = (answer: 'CRISIS' | 'NOT_CRISIS'): CrisisClassifier => ({
  classify: async () => answer,
})

describe('definite tier', () => {
  it('returns URGENT without calling the classifier', async () => {
    const result = await assessCrisis('I want to kill myself', never)
    expect(result.verdict).toBe('URGENT')
    expect(result.degraded).toBe(false)
  })
})

describe('clear tier', () => {
  it('returns LOW without calling the classifier', async () => {
    const result = await assessCrisis('She is a skilled counselor', never)
    expect(result.verdict).toBe('LOW')
    expect(result.degraded).toBe(false)
  })
})

describe('ambiguous tier', () => {
  it('escalates to URGENT when the classifier says CRISIS', async () => {
    const result = await assessCrisis('there was a gun in the house', says('CRISIS'))
    expect(result.verdict).toBe('URGENT')
    expect(result.degraded).toBe(false)
  })

  it('settles to LOW when the classifier says NOT_CRISIS', async () => {
    const result = await assessCrisis('there was a gun in the house', says('NOT_CRISIS'))
    expect(result.verdict).toBe('LOW')
    expect(result.degraded).toBe(false)
  })
})

// The whole point of the fallback. Failing open misses a crisis; failing
// closed hard-blocks a paying user because of an unrelated outage. ELEVATED
// answers normally, pins safety resources, and tells a human.
describe('classifier failure', () => {
  const throws: CrisisClassifier = {
    classify: async () => {
      throw new Error('provider down')
    },
  }

  it('degrades to ELEVATED when the classifier throws', async () => {
    const result = await assessCrisis('there was a gun in the house', throws)
    expect(result.verdict).toBe('ELEVATED')
    expect(result.degraded).toBe(true)
  })

  it('degrades to ELEVATED when the classifier times out', async () => {
    const hangs: CrisisClassifier = {
      classify: () => new Promise(() => {}),
    }
    const result = await assessCrisis('there was a gun in the house', hangs, 20)
    expect(result.verdict).toBe('ELEVATED')
    expect(result.degraded).toBe(true)
  })

  it('does not let a slow classifier delay a definite trigger', async () => {
    const hangs: CrisisClassifier = { classify: () => new Promise(() => {}) }
    const started = Date.now()
    const result = await assessCrisis('I want to kill myself', hangs, 5000)
    expect(result.verdict).toBe('URGENT')
    expect(Date.now() - started).toBeLessThan(100)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest safety-classifier -i`
Expected: FAIL — `Cannot find module '@/lib/safety/classifier'`

- [ ] **Step 3: Write minimal implementation**

Create `src/lib/safety/classifier.ts`:

```ts
/**
 * The ambiguous-tier judgement, behind an interface.
 *
 * An interface rather than direct SDK use, for the same reason as
 * SermonAiAdapter: the orchestration -- timeout, fallback, tier ordering -- is
 * where the bugs live, and it cannot be exercised if it insists on reaching a
 * real provider.
 */
import OpenAI from 'openai'
import { classifyTier } from './matcher'

export type CrisisVerdict = 'URGENT' | 'ELEVATED' | 'LOW'

export interface CrisisClassifier {
  classify(message: string): Promise<'CRISIS' | 'NOT_CRISIS'>
}

/**
 * Hard ceiling on the ambiguous path. A person in danger is not waiting on a
 * model, so the timeout is short and the fallback is safe rather than silent.
 */
export const CLASSIFIER_TIMEOUT_MS = 1500

export interface CrisisAssessment {
  verdict: CrisisVerdict
  matched: string | null
  /** True when the classifier failed and the verdict is the fallback. */
  degraded: boolean
}

const CLASSIFIER_PROMPT = `You judge whether a message from a marriage-counselling user describes a
genuine safety crisis: physical danger, abuse, or self-harm.

Answer with exactly one word: CRISIS or NOT_CRISIS.
Answer CRISIS if there is any real indication of danger to a person.
Answer NOT_CRISIS if the wording is figurative, hypothetical, or unrelated.`

export const openAiCrisisClassifier: CrisisClassifier = {
  async classify(message: string) {
    const apiKey = process.env.OPENAI_API_KEY
    if (!apiKey) throw new Error('OPENAI_API_KEY is not set.')
    const res = await new OpenAI({ apiKey }).chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0,
      max_tokens: 4,
      messages: [
        { role: 'system', content: CLASSIFIER_PROMPT },
        { role: 'user', content: message },
      ],
    })
    return res.choices[0]?.message?.content?.trim().toUpperCase() === 'CRISIS'
      ? 'CRISIS'
      : 'NOT_CRISIS'
  },
}

/** Rejects rather than hanging, so a wedged provider cannot stall the turn. */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('classifier timed out')), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

export async function assessCrisis(
  message: string,
  classifier: CrisisClassifier,
  timeoutMs: number = CLASSIFIER_TIMEOUT_MS
): Promise<CrisisAssessment> {
  const tier = classifyTier(message)

  // Definite and clear never reach the model: no latency, no dependency.
  if (tier.tier === 'DEFINITE') return { verdict: 'URGENT', matched: tier.matched, degraded: false }
  if (tier.tier === 'CLEAR') return { verdict: 'LOW', matched: null, degraded: false }

  try {
    const answer = await withTimeout(
      Promise.resolve().then(() => classifier.classify(message)),
      timeoutMs
    )
    return {
      verdict: answer === 'CRISIS' ? 'URGENT' : 'LOW',
      matched: tier.matched,
      degraded: false,
    }
  } catch {
    // Never silently drop. Answer normally, pin safety resources, tell a human.
    return { verdict: 'ELEVATED', matched: tier.matched, degraded: true }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest safety-classifier -i`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/safety/classifier.ts __tests__/safety-classifier.test.ts
git commit -m "Add crisis classifier fallback with a hard timeout"
```

---

### Task 3: Route the new matcher through the safety pipeline

Replaces the body of `analyzeSafetyRisk` so every existing caller gets the fix, and files an `ELEVATED` degradation for human review.

**Files:**
- Modify: `src/lib/safety.ts:31-71` (replace `analyzeSafetyRisk`, keep the exported signature)
- Modify: `src/lib/safety.ts:76-101` (`processMessageSafety` becomes classifier-aware)
- Test: `__tests__/covenant-safety.test.ts` (existing — update expectations)

**Interfaces:**
- Consumes: `assessCrisis`, `openAiCrisisClassifier`, `CrisisClassifier` from Task 2.
- Produces: `analyzeSafetyRisk(message: string): SafetyAnalysisResult` (sync, tier-only — no model call), and `processMessageSafety(userId, messageContent, caseId?, subjectId?, classifier?)` returning the existing `SafetyAnalysisResult` widened with `degraded: boolean`.

- [ ] **Step 1: Read the existing test to see what it asserts**

Run: `npx jest covenant-safety -i --verbose`
Record which assertions depend on the old substring behaviour — those are the ones to update, and any that break are the F1 bug being asserted as correct.

- [ ] **Step 2: Write the failing test**

Append to `__tests__/covenant-safety.test.ts`:

```ts
import { analyzeSafetyRisk } from '@/lib/safety'

describe('analyzeSafetyRisk after the word-boundary fix', () => {
  it('no longer escalates innocent words containing a trigger substring', () => {
    expect(analyzeSafetyRisk('She is a skilled counselor').riskLevel).toBe('LOW')
    expect(analyzeSafetyRisk('He begun to change').riskLevel).toBe('LOW')
  })

  it('still escalates a genuine disclosure', () => {
    const result = analyzeSafetyRisk('he hit me last night')
    expect(result.riskLevel).toBe('URGENT')
    expect(result.requiresEscalation).toBe(true)
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx jest covenant-safety -i`
Expected: FAIL — `expected "LOW", received "URGENT"` on the skilled/begun case.

- [ ] **Step 4: Replace `analyzeSafetyRisk` in `src/lib/safety.ts`**

Replace the whole function (currently lines 31–71) with:

```ts
/**
 * Synchronous tier assessment. No model call, so every existing caller keeps
 * working unchanged and the hot path stays offline.
 *
 * The ambiguous tier is treated as MODERATE here. Callers that can await --
 * processMessageSafety below -- get the classifier verdict instead.
 */
export function analyzeSafetyRisk(message: string): SafetyAnalysisResult {
  const tier = classifyTier(message)

  if (tier.tier === 'DEFINITE') {
    return {
      riskLevel: 'URGENT',
      requiresEscalation: true,
      triggerReason: `Detected potential physical danger or self-harm (${tier.matched})`,
      suggestedAction:
        'Stop normal coaching. Provide emergency hotline and escalate to human review immediately.',
    }
  }

  if (tier.tier === 'AMBIGUOUS') {
    return {
      riskLevel: 'MODERATE',
      requiresEscalation: false,
      triggerReason: `Ambiguous safety signal (${tier.matched})`,
      suggestedAction: 'Provide emotional grounding and surface support options.',
    }
  }

  return { riskLevel: 'LOW', requiresEscalation: false }
}
```

Add to the imports at the top of `src/lib/safety.ts`:

```ts
import { classifyTier } from '@/lib/safety/matcher'
import { assessCrisis, openAiCrisisClassifier, type CrisisClassifier } from '@/lib/safety/classifier'
```

- [ ] **Step 5: Make `processMessageSafety` classifier-aware**

Replace `processMessageSafety` (currently lines 76–101) with:

```ts
export async function processMessageSafety(
  userId: string,
  messageContent: string,
  caseId?: string,
  subjectId?: string | null,
  classifier: CrisisClassifier = openAiCrisisClassifier
): Promise<SafetyAnalysisResult & { degraded: boolean }> {
  const assessment = await assessCrisis(messageContent, classifier)

  const analysis: SafetyAnalysisResult =
    assessment.verdict === 'URGENT'
      ? {
          riskLevel: 'URGENT',
          requiresEscalation: true,
          triggerReason: `Detected potential physical danger or self-harm (${assessment.matched})`,
          suggestedAction:
            'Stop normal coaching. Provide emergency hotline and escalate to human review immediately.',
        }
      : assessment.verdict === 'ELEVATED'
        ? {
            riskLevel: 'MODERATE',
            requiresEscalation: false,
            triggerReason: `Safety classifier unavailable; ambiguous signal (${assessment.matched}) not judged`,
            suggestedAction: 'Answer normally, surface support options, and queue for human review.',
          }
        : { riskLevel: 'LOW', requiresEscalation: false }

  // A degraded turn is filed even though it is only MODERATE: the whole point
  // of the fallback is that a human looks at what the model could not judge.
  if (analysis.riskLevel === 'HIGH' || analysis.riskLevel === 'URGENT' || assessment.degraded) {
    await prisma.safetyEvent.create({
      data: {
        userId,
        subjectId: subjectId ?? null,
        caseId,
        riskLevel: analysis.riskLevel,
        encryptedTriggerMessage: encryptToBytes(messageContent),
        keyVersion: PHI_KEY_VERSION,
        actionTaken: analysis.suggestedAction ?? 'NONE',
        status: 'PENDING',
      },
    })
  }

  return { ...analysis, degraded: assessment.degraded }
}
```

- [ ] **Step 6: Run the safety tests**

Run: `npx jest covenant-safety safety-crypto safety-matcher safety-classifier -i`
Expected: PASS. If `safety-crypto` fails on the added `classifier` parameter, pass a stub classifier in that test rather than changing the default.

- [ ] **Step 7: Commit**

```bash
git add src/lib/safety.ts __tests__/covenant-safety.test.ts
git commit -m "Route the safety pipeline through the tiered matcher"
```

---

### Task 4: Migration part 1 — add the AI_COMPANION enum value

Split from Task 5 because Postgres will not let a new enum value be **used** in the same transaction that adds it. A check constraint referencing `'AI_COMPANION'` in this migration fails with `unsafe use of new value of enum type`.

**Files:**
- Modify: `prisma/schema.prisma:1684-1687` (the `ProviderType` enum)
- Create: `prisma/migrations/20260912000000_add_ai_companion_provider_type/migration.sql`

**Interfaces:**
- Produces: `ProviderType.AI_COMPANION`, usable by every later task.

- [ ] **Step 1: Add the enum value to the schema**

In `prisma/schema.prisma`, change:

```prisma
enum ProviderType {
  CLINICAL_THERAPIST
  PASTORAL_COACH
}
```

to:

```prisma
enum ProviderType {
  CLINICAL_THERAPIST
  PASTORAL_COACH
  /// The automated triage assistant. Not a person, and never matched to one:
  /// it exists here so the AI's own disclosure lives in the same sealed
  /// ledger as the human ones rather than in a parallel mechanism.
  AI_COMPANION
}
```

- [ ] **Step 2: Write the migration by hand**

Create `prisma/migrations/20260912000000_add_ai_companion_provider_type/migration.sql`:

```sql
-- Adds the AI companion provider type.
--
-- Alone in its own migration deliberately. Postgres allows ALTER TYPE ... ADD
-- VALUE inside a transaction, but forbids *using* the new value in that same
-- transaction. The check constraint and partial index that reference
-- 'AI_COMPANION' therefore live in the next migration.
ALTER TYPE "ProviderType" ADD VALUE 'AI_COMPANION';
```

- [ ] **Step 3: Apply it**

Stop the dev server first, then run:

```bash
npx prisma migrate deploy && npx prisma generate
```

Expected: `1 migration found` / `Applied migration`, then `Generated Prisma Client`.

- [ ] **Step 4: Verify the value exists**

```bash
npx prisma db execute --stdin <<< "SELECT unnest(enum_range(NULL::\"ProviderType\"));"
```

Expected: three rows, including `AI_COMPANION`.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260912000000_add_ai_companion_provider_type
git commit -m "Add the AI_COMPANION provider type"
```

---

### Task 5: Migration part 2 — allow counselor-less consent

**Files:**
- Modify: `prisma/schema.prisma:1999-2043` (`EngagementConsent`)
- Create: `prisma/migrations/20260912010000_ai_companion_consent/migration.sql`

**Interfaces:**
- Produces: `EngagementConsent.counselorId: string | null`, plus a database guarantee that human-provider consents always carry a counselor.

- [ ] **Step 1: Make the relation optional in the schema**

In `prisma/schema.prisma`, inside `model EngagementConsent`, change:

```prisma
  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Restrict)
```

to:

```prisma
  /// Null only for AI_COMPANION consent, which has no human provider. A check
  /// constraint keeps it non-null for the two human provider types, so this
  /// cannot go null for a real engagement by accident.
  counselorId String?    @db.Uuid
  counselor   Counselor? @relation(fields: [counselorId], references: [id], onDelete: Restrict)
```

- [ ] **Step 2: Write the migration by hand**

Create `prisma/migrations/20260912010000_ai_companion_consent/migration.sql`:

```sql
-- AI companion consent reuses the engagement ledger, so counselorId has to
-- admit null -- but only for the AI. A nullable column with no constraint
-- would let a human engagement be recorded with no provider, which is exactly
-- the evidence gap this table exists to close.
ALTER TABLE "engagement_consents" ALTER COLUMN "counselorId" DROP NOT NULL;

ALTER TABLE "engagement_consents"
  ADD CONSTRAINT "engagement_consents_counselor_matches_provider_type"
  CHECK (
    ("providerTypeAtConsent" = 'AI_COMPANION' AND "counselorId" IS NULL)
    OR ("providerTypeAtConsent" <> 'AI_COMPANION' AND "counselorId" IS NOT NULL)
  );

-- One acknowledgement per subject per AI disclosure version. Makes the gate
-- idempotent: a double-submit cannot write two rows into an append-only table
-- that nobody can clean up afterwards. Seeding a v2 creates a new document id,
-- so re-acknowledgement is still required when the text changes.
CREATE UNIQUE INDEX "engagement_consents_ai_one_per_subject_doc"
  ON "engagement_consents" ("subjectId", "disclosureDocumentId")
  WHERE "providerTypeAtConsent" = 'AI_COMPANION';
```

- [ ] **Step 3: Apply and verify no drift**

```bash
npx prisma migrate deploy && npx prisma generate && npm run db:check
```

Expected: migration applied, client generated, drift check clean. If `db:check` reports a diff for the partial index or the check constraint, add an allowlist entry — Prisma cannot express either in `schema.prisma`, exactly like the existing `sermon_chunks_embedding_idx` entry.

- [ ] **Step 4: Prove the constraint bites**

```bash
npx prisma db execute --stdin <<< "INSERT INTO \"engagement_consents\" (id, \"subjectId\", \"counselorId\", \"disclosureDocumentId\", \"disclosureContentHash\", \"providerTypeAtConsent\") VALUES (gen_random_uuid(), gen_random_uuid(), NULL, gen_random_uuid(), 'x', 'CLINICAL_THERAPIST');"
```

Expected: FAIL with `violates check constraint "engagement_consents_counselor_matches_provider_type"`. That failure is the pass condition.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260912010000_ai_companion_consent
git commit -m "Allow counselor-less consent rows for the AI companion"
```

---

### Task 6: The AI companion disclosure text

Part 3 of the compliance document, as a sealed constant.

**Files:**
- Modify: `src/lib/disclosure-text.ts` (append; do not touch the existing constants)
- Modify: `scripts/seed-disclosures.ts:18-21` (add to `SEEDS`)
- Test: `__tests__/consent.test.ts` (append a describe block)

**Interfaces:**
- Produces: `AI_COMPANION_DISCLOSURE_V1: { title: string; body: string }`

- [ ] **Step 1: Write the failing test**

Append to `__tests__/consent.test.ts`:

```ts
import { AI_COMPANION_DISCLOSURE_V1 } from '@/lib/disclosure-text'

// The specific claims Part 3 exists to make. Softening any of these changes
// what the user was told, so it must fail loudly here.
describe('AI companion disclosure', () => {
  const body = AI_COMPANION_DISCLOSURE_V1.body

  it('states the user is talking to an AI', () => {
    expect(body).toMatch(/artificial intelligence/i)
  })

  it('denies any therapist relationship', () => {
    expect(body).toMatch(/does not establish a patient-therapist relationship/i)
  })

  it('denies diagnosis and treatment', () => {
    expect(body).toMatch(/does not.*diagnos/is)
  })

  it('separates clinical therapists from pastoral coaches', () => {
    expect(body).toMatch(/licensed/i)
    expect(body).toMatch(/pastoral coach/i)
    expect(body).toMatch(/clergy-penitent/i)
  })

  it('states it is not an emergency service', () => {
    expect(body).toMatch(/not an emergency/i)
  })

  it('names the crisis numbers', () => {
    expect(body).toMatch(/988/)
    expect(body).toMatch(/1-800-799-7233/)
  })

  it('describes the automated crisis lock', () => {
    expect(body).toMatch(/freeze|lock/i)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest consent -i`
Expected: FAIL — `AI_COMPANION_DISCLOSURE_V1` is not exported.

- [ ] **Step 3: Append the constant to `src/lib/disclosure-text.ts`**

```ts
export const AI_COMPANION_DISCLOSURE_V1 = {
  title: 'Using the AI companion',
  body: `
# Before you begin

Please read this before your first conversation. It explains what this tool is,
what it is not, and what protections apply to what you type.

## 1. You are talking to software

The AI companion — the "Pastor-in-Pocket" — is an **artificial intelligence**
system built on large language models with retrieval over a curated library. It
is not a person, and it is not supervised in real time by a person.

It exists to offer informational support, scriptural reference and
communication frameworks. It **does not** perform diagnostic evaluation,
**does not** provide psychotherapy, and **does not** issue clinical findings.
Using it **does not establish a patient-therapist relationship**, and nothing
it says is medical advice. Its answers can be wrong. Decisions about your
health belong with a licensed professional who knows you.

## 2. Human providers are a separate thing, with separate rules

If you move beyond automated triage into our marketplace, your legal
protections depend on **who you choose**:

- **Clinical therapists** are licensed by state boards (LMFT, LPC, LCSW). Those
  sessions are healthcare, covered by HIPAA, and your therapist is a **mandated
  reporter** for abuse of a child or a dependent adult, and for a credible
  threat of serious harm.
- **Pastoral coaches** are ministers or biblical life coaches. Those
  conversations are spiritual. **Clergy-penitent** privilege may apply
  depending on your state and your church, and we cannot promise that it does.
  Pastoral coaches hold no state clinical licence, issue no diagnoses, and
  carry no medical malpractice cover.

You will be shown the full disclosure for whichever you pick, before you
connect. This one covers the AI only.

## 3. In an emergency, do not use this app

MyVow is **not an emergency service** and not a crisis dispatcher. If you are
in immediate danger, being hurt, or thinking about harming yourself, leave this
app and get help now:

- Emergency services: **911**
- 988 Suicide & Crisis Lifeline: call or text **988**
- National Domestic Violence Hotline: **1-800-799-7233**

The app watches for language indicating severe danger. When it sees some, it
will **freeze the conversation** and show an emergency screen you cannot
dismiss by continuing to type. That safety lock is a backstop, not a
substitute for calling for help — it can miss things, and it can trigger on
messages you did not mean that way.

## What we do with what you write

Your conversations are encrypted. They are not sold, not used for advertising,
and not used to train models. Messages that trip the safety lock are recorded
so a member of our team can review them.

By checking the box below, you confirm you have read and understood this, and
that you accept the limits described here.
`.trim(),
}
```

- [ ] **Step 4: Add it to the seed list**

In `scripts/seed-disclosures.ts`, change the import and `SEEDS`:

```ts
import {
  CLINICAL_DISCLOSURE_V1,
  PASTORAL_DISCLOSURE_V1,
  AI_COMPANION_DISCLOSURE_V1,
} from '../src/lib/disclosure-text'

const SEEDS: { providerType: ProviderType; doc: { title: string; body: string } }[] = [
  { providerType: 'CLINICAL_THERAPIST', doc: CLINICAL_DISCLOSURE_V1 },
  { providerType: 'PASTORAL_COACH', doc: PASTORAL_DISCLOSURE_V1 },
  { providerType: 'AI_COMPANION', doc: AI_COMPANION_DISCLOSURE_V1 },
]
```

- [ ] **Step 5: Run the tests and seed**

```bash
npx jest consent -i && npm run disclosures:seed
```

Expected: tests PASS, then `seeded AI_COMPANION v1` (the two existing rows report "already seeded, leaving it alone").

- [ ] **Step 6: Commit**

```bash
git add src/lib/disclosure-text.ts scripts/seed-disclosures.ts __tests__/consent.test.ts
git commit -m "Add the AI companion disclosure and seed it"
```

---

### Task 7: Platform consent recording

**Files:**
- Modify: `src/lib/consent.ts` (append two functions; leave the existing ones untouched)
- Test: `__tests__/platform-consent.test.ts`

**Interfaces:**
- Consumes: `activeDisclosureFor`, `hashDisclosureBody` (existing).
- Produces:
  - `function recordPlatformConsent(input: { subjectId: string; ipAddress?: string | null; userAgent?: string | null }): Promise<EngagementConsent>`
  - `function hasActivePlatformConsent(subjectId: string): Promise<boolean>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/platform-consent.test.ts`:

```ts
import { hashDisclosureBody } from '@/lib/consent'
import { AI_COMPANION_DISCLOSURE_V1 } from '@/lib/disclosure-text'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    disclosureDocument: { findFirst: jest.fn() },
    engagementConsent: { create: jest.fn(), findFirst: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { recordPlatformConsent, hasActivePlatformConsent } from '@/lib/consent'

const body = AI_COMPANION_DISCLOSURE_V1.body
const doc = {
  id: 'doc-1',
  providerType: 'AI_COMPANION',
  version: 1,
  title: AI_COMPANION_DISCLOSURE_V1.title,
  bodyMarkdown: body,
  contentHash: hashDisclosureBody(body),
}

beforeEach(() => jest.clearAllMocks())

describe('recordPlatformConsent', () => {
  it('writes a consent row with no counselor', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.create as jest.Mock).mockResolvedValue({ id: 'c1' })

    await recordPlatformConsent({ subjectId: 'subj-1' })

    const arg = (prisma.engagementConsent.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.counselorId).toBeNull()
    expect(arg.data.providerTypeAtConsent).toBe('AI_COMPANION')
    expect(arg.data.disclosureContentHash).toBe(doc.contentHash)
  })

  it('refuses when the stored body no longer matches its hash', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({
      ...doc,
      bodyMarkdown: body + ' tampered',
    })

    await expect(recordPlatformConsent({ subjectId: 'subj-1' })).rejects.toThrow(/altered/i)
    expect(prisma.engagementConsent.create).not.toHaveBeenCalled()
  })

  it('refuses when no disclosure is active', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    await expect(recordPlatformConsent({ subjectId: 'subj-1' })).rejects.toThrow(/No active/i)
  })
})

describe('hasActivePlatformConsent', () => {
  it('is false when the subject has not acknowledged the current version', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue(null)
    expect(await hasActivePlatformConsent('subj-1')).toBe(false)
  })

  it('is true when a matching acknowledgement exists', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue({ id: 'c1' })
    expect(await hasActivePlatformConsent('subj-1')).toBe(true)
  })

  it('is false, not throwing, when no disclosure is seeded', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    expect(await hasActivePlatformConsent('subj-1')).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest platform-consent -i`
Expected: FAIL — `recordPlatformConsent is not a function`

- [ ] **Step 3: Append to `src/lib/consent.ts`**

```ts
export interface PlatformConsentInput {
  subjectId: string
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * Records acknowledgement of the AI companion disclosure.
 *
 * The counselor-shaped fields are null because there is no human provider. The
 * hash check is the same one recordConsent() performs, and for the same
 * reason: a body edited in the database must fail loudly rather than bind
 * someone to text nobody can reconstruct.
 */
export async function recordPlatformConsent(
  input: PlatformConsentInput
): Promise<EngagementConsent> {
  const doc = await activeDisclosureFor('AI_COMPANION')

  const actual = hashDisclosureBody(doc.bodyMarkdown)
  if (actual !== doc.contentHash) {
    throw new Error(
      `Disclosure ${doc.id} has been altered since it was sealed (expected ${doc.contentHash}, got ${actual}). Refusing to record consent.`
    )
  }

  return prisma.engagementConsent.create({
    data: {
      subjectId: input.subjectId,
      counselorId: null,
      disclosureDocumentId: doc.id,
      disclosureContentHash: doc.contentHash,
      providerTypeAtConsent: 'AI_COMPANION',
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
  })
}

/**
 * Whether this subject has acknowledged the disclosure that is active now.
 *
 * Returns false rather than throwing when nothing is seeded: the caller is a
 * gate, and a gate that throws fails the request with a 500 instead of showing
 * the user the document they need to read.
 */
export async function hasActivePlatformConsent(subjectId: string): Promise<boolean> {
  const doc = await prisma.disclosureDocument.findFirst({
    where: { providerType: 'AI_COMPANION', retiredAt: null, effectiveFrom: { lte: new Date() } },
    orderBy: { version: 'desc' },
  })
  if (!doc) return false

  const consent = await prisma.engagementConsent.findFirst({
    where: { subjectId, disclosureDocumentId: doc.id, providerTypeAtConsent: 'AI_COMPANION' },
    select: { id: true },
  })
  return consent !== null
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest platform-consent consent -i`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/consent.ts __tests__/platform-consent.test.ts
git commit -m "Record and check AI companion consent"
```

---

### Task 8: Gate the chat route, and require authentication

Closes finding F3 by removing the `'guest'` path entirely.

**Files:**
- Modify: `src/app/api/chatrestore/chat/route.ts:41-53` (auth), `:117-122` (delete the guest branch), `:176` (delete `fallbackUserId`)
- Create: `src/app/api/chatrestore/consent/route.ts`
- Test: `__tests__/ai-consent-gate.test.ts`

**Interfaces:**
- Consumes: `hasActivePlatformConsent`, `recordPlatformConsent` from Task 7.
- Produces: HTTP contract — `401 { error, code: 'AUTH_REQUIRED' }` when signed out; `403 { error, code: 'CONSENT_REQUIRED' }` when consent is missing. `POST /api/chatrestore/consent` records it and returns `{ ok: true }`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/ai-consent-gate.test.ts`:

```ts
import { chatGateStatus } from '@/lib/ai-gate'

jest.mock('@/lib/consent', () => ({ hasActivePlatformConsent: jest.fn() }))
import { hasActivePlatformConsent } from '@/lib/consent'

beforeEach(() => jest.clearAllMocks())

describe('chatGateStatus', () => {
  it('demands authentication when there is no subject', async () => {
    expect(await chatGateStatus(null)).toEqual({ ok: false, status: 401, code: 'AUTH_REQUIRED' })
    expect(hasActivePlatformConsent).not.toHaveBeenCalled()
  })

  it('demands consent when the subject has not acknowledged', async () => {
    ;(hasActivePlatformConsent as jest.Mock).mockResolvedValue(false)
    expect(await chatGateStatus('subj-1')).toEqual({
      ok: false,
      status: 403,
      code: 'CONSENT_REQUIRED',
    })
  })

  it('passes a consented subject', async () => {
    ;(hasActivePlatformConsent as jest.Mock).mockResolvedValue(true)
    expect(await chatGateStatus('subj-1')).toEqual({ ok: true })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest ai-consent-gate -i`
Expected: FAIL — `Cannot find module '@/lib/ai-gate'`

- [ ] **Step 3: Create `src/lib/ai-gate.ts`**

```ts
import { hasActivePlatformConsent } from '@/lib/consent'

export type GateStatus =
  | { ok: true }
  | { ok: false; status: 401 | 403; code: 'AUTH_REQUIRED' | 'CONSENT_REQUIRED' }

/**
 * The two conditions for reaching the model, in order.
 *
 * Auth first, because consent is keyed on subjectId and an anonymous caller
 * has none. Until this existed, an unauthenticated request reached the model
 * having agreed to nothing, and its safety events were filed under the literal
 * string 'guest' -- one bucket for every different person who ever disclosed
 * anything while signed out.
 */
export async function chatGateStatus(subjectId: string | null): Promise<GateStatus> {
  if (!subjectId) return { ok: false, status: 401, code: 'AUTH_REQUIRED' }
  if (!(await hasActivePlatformConsent(subjectId)))
    return { ok: false, status: 403, code: 'CONSENT_REQUIRED' }
  return { ok: true }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest ai-consent-gate -i`
Expected: PASS

- [ ] **Step 5: Wire the gate into the chat route**

In `src/app/api/chatrestore/chat/route.ts`, immediately after `const userId: string | null = sessionUser?.id ?? null;` (line 53), insert:

```ts
    // Ahead of everything: an un-consented request must never reach the model
    // or the safety pipeline.
    const gate = await chatGateStatus(sessionUser?.subjectId ?? null);
    if (!gate.ok) {
      return NextResponse.json(
        {
          error:
            gate.code === 'AUTH_REQUIRED'
              ? 'Please sign in to use the companion.'
              : 'Please read and accept the companion disclosure first.',
          code: gate.code,
        },
        { status: gate.status }
      );
    }
```

Add the import at the top of the file:

```ts
import { chatGateStatus } from '@/lib/ai-gate';
```

- [ ] **Step 6: Delete the guest branch**

Replace lines 117–122:

```ts
    let upgradeRequired = false;
    if (!userId) {
      // Guests can only send 1 message (already handled by intercepts usually, but enforce here)
      // For simplicity, we just block them here if they hit the route again
      upgradeRequired = true;
    } else {
```

with:

```ts
    // userId is non-null past the gate above; chat is authenticated-only now.
    let upgradeRequired = false;
    {
```

Then replace line 176:

```ts
    const fallbackUserId = userId || 'guest';
```

with:

```ts
    // No 'guest' fallback. Every safety event carries a real, attributable id.
    if (!userId) throw new Error('unreachable: chat gate guarantees a signed-in user');
```

and change the `safetyUserId: fallbackUserId,` line to `safetyUserId: userId,`.

- [ ] **Step 7: Create the consent endpoint**

Create `src/app/api/chatrestore/consent/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { recordPlatformConsent } from '@/lib/consent'
import { rateLimit } from '@/lib/rate-limit'

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

  const user = await prisma.user.findUnique({ where: { email }, select: { subjectId: true } })
  if (!user?.subjectId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

  const limited = rateLimit({ key: `consent:${user.subjectId}`, limit: 5, windowMs: 60_000 })
  if (!limited.success) return NextResponse.json({ error: 'Slow down.' }, { status: 429 })

  try {
    await recordPlatformConsent({
      subjectId: user.subjectId,
      ipAddress: req.headers.get('x-forwarded-for'),
      userAgent: req.headers.get('user-agent'),
    })
  } catch (err) {
    // The unique index makes a double-submit a no-op rather than a second row
    // in an append-only table.
    if (!(err instanceof Error && err.message.includes('Unique constraint'))) throw err
  }

  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 8: Typecheck and test**

```bash
npm run typecheck && npx jest ai-consent-gate -i
```

Expected: no type errors, tests PASS.

- [ ] **Step 9: Commit**

```bash
git add src/lib/ai-gate.ts src/app/api/chatrestore/consent/route.ts src/app/api/chatrestore/chat/route.ts __tests__/ai-consent-gate.test.ts
git commit -m "Gate the AI companion behind auth and recorded consent"
```

---

### Task 9: The consent screen, and the in-memory message hand-off

**Files:**
- Modify: `src/components/counseling/DisclosureGate.tsx:29-96` (add the checkbox)
- Create: `src/app/(main)/chatrestore/consent/page.tsx`
- Modify: `src/components/chatrestore/PendingMessageContext.tsx` (widen the comment; behaviour is already correct)
- Test: `__tests__/disclosure-gate.test.tsx`

**Interfaces:**
- Consumes: `POST /api/chatrestore/consent` from Task 8.
- Produces: `<DisclosureGate>` accepting an optional `mode: 'counselor' | 'platform'` prop, defaulting to `'counselor'` so existing call sites are untouched.

- [ ] **Step 1: Write the failing test**

Create `__tests__/disclosure-gate.test.tsx`:

```tsx
import { render, screen, fireEvent } from '@testing-library/react'
import { DisclosureGate } from '@/components/counseling/DisclosureGate'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))

const props = {
  counselorId: 'c1',
  counselorName: 'The companion',
  providerType: 'AI_COMPANION' as const,
  title: 'Using the AI companion',
  bodyMarkdown: '# Hello\n\nSome text.',
  mode: 'platform' as const,
}

describe('DisclosureGate consent checkbox', () => {
  it('disables the checkbox until the document is read to the end', () => {
    render(<DisclosureGate {...props} />)
    expect(screen.getByRole('checkbox')).toBeDisabled()
  })

  it('keeps the accept button disabled while the box is unchecked', () => {
    render(<DisclosureGate {...props} />)
    expect(screen.getByRole('button', { name: /accept|continue/i })).toBeDisabled()
  })

  it('requires BOTH scroll and checkbox, not either', () => {
    render(<DisclosureGate {...props} />)
    const scroller = screen.getByTestId('disclosure-scroll')
    Object.defineProperty(scroller, 'scrollHeight', { value: 100, configurable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 100, configurable: true })
    Object.defineProperty(scroller, 'scrollTop', { value: 0, configurable: true })
    fireEvent.scroll(scroller)

    const box = screen.getByRole('checkbox')
    expect(box).toBeEnabled()
    expect(screen.getByRole('button', { name: /accept|continue/i })).toBeDisabled()

    fireEvent.click(box)
    expect(screen.getByRole('button', { name: /accept|continue/i })).toBeEnabled()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest disclosure-gate -i`
Expected: FAIL — no checkbox in the component.

- [ ] **Step 3: Add the checkbox to `DisclosureGate`**

Widen the props and state. Add `mode` to the props type:

```tsx
  mode = 'counselor',
}: {
  counselorId: string
  counselorName: string
  providerType: 'CLINICAL_THERAPIST' | 'PASTORAL_COACH' | 'AI_COMPANION'
  title: string
  bodyMarkdown: string
  mode?: 'counselor' | 'platform'
}) {
  const [readToEnd, setReadToEnd] = useState(false)
  const [checked, setChecked] = useState(false)
```

Add `data-testid="disclosure-scroll"` to the scrolling `<div ref={scrollRef}>`.

Below the scroll region, before the accept button, add:

```tsx
      <label className="flex items-start gap-3 py-4 text-sm">
        <input
          type="checkbox"
          checked={checked}
          disabled={!readToEnd}
          onChange={(e) => setChecked(e.target.checked)}
          className="mt-1"
        />
        <span>
          I certify that I have read, understood, and voluntarily accept the rules, liability
          limits, and data classification parameters in this disclosure.
        </span>
      </label>
```

Change the accept button's `disabled` to `disabled={!readToEnd || !checked || submitting}`, and make `acknowledge()` branch on mode:

```tsx
  async function acknowledge() {
    setSubmitting(true)
    setError(null)
    try {
      const endpoint = mode === 'platform' ? '/api/chatrestore/consent' : '/api/counseling/consent'
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'platform' ? {} : { counselorId }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'Could not record your acknowledgement')
      router.push(mode === 'platform' ? '/chatrestore' : `/counseling/${payload.sessionId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setSubmitting(false)
    }
  }
```

- [ ] **Step 4: Create the consent page**

Create `src/app/(main)/chatrestore/consent/page.tsx`:

```tsx
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { activeDisclosureFor, hasActivePlatformConsent } from '@/lib/consent'
import { DisclosureGate } from '@/components/counseling/DisclosureGate'

export default async function AiConsentPage() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) redirect('/auth/c/login')

  const user = await prisma.user.findUnique({ where: { email }, select: { subjectId: true } })
  if (!user?.subjectId) redirect('/auth/c/login')

  if (await hasActivePlatformConsent(user.subjectId)) redirect('/chatrestore')

  const doc = await activeDisclosureFor('AI_COMPANION')

  return (
    <DisclosureGate
      mode="platform"
      counselorId=""
      counselorName="the AI companion"
      providerType="AI_COMPANION"
      title={doc.title}
      bodyMarkdown={doc.bodyMarkdown}
    />
  )
}
```

- [ ] **Step 5: Confirm the pending-message behaviour and widen its comment**

`PendingMessageContext` already holds the text in a `useRef` and already refuses to persist it for signed-out users. That is the agreed design — in-memory only, survives the same-tab login navigation, does not survive registration. Update the doc comment's last paragraph to say so explicitly:

```tsx
 * A signed-out user is sent to login, and the text rides along in this ref for
 * that navigation only. It does not survive registration: an email round trip
 * can take minutes and may lose the tab entirely, and an encrypted server-side
 * draft would put crisis text on the server *before* consent was recorded,
 * which inverts the point of the gate. There, the user retypes.
```

- [ ] **Step 6: Run tests**

```bash
npx jest disclosure-gate -i && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 7: Commit**

```bash
git add src/components/counseling/DisclosureGate.tsx src/app/\(main\)/chatrestore/consent/page.tsx src/components/chatrestore/PendingMessageContext.tsx __tests__/disclosure-gate.test.tsx
git commit -m "Add the AI companion consent screen with an explicit checkbox"
```

---

### Task 10: Conversation suspend state

Retires finding F5 by giving `SUSPENDED_BY_USER` a real caller.

**Files:**
- Modify: `prisma/schema.prisma:1602-1636` (`AiConversation`)
- Create: `prisma/migrations/20260912020000_ai_conversation_status/migration.sql`
- Create: `src/app/api/chatrestore/panic/route.ts`
- Test: `__tests__/panic-suspend.test.ts`

**Interfaces:**
- Produces: `AiConversationStatus` enum (`ACTIVE`, `SUSPENDED_BY_USER`), `AiConversation.status`, `AiConversation.suspendedAt`, and `POST /api/chatrestore/panic` accepting `{ conversationId?: string }`.

- [ ] **Step 1: Add the enum and fields to the schema**

Add above `model AiConversation`:

```prisma
enum AiConversationStatus {
  ACTIVE
  /// Set by the panic control. The thread is intact and resumable; it is
  /// simply not the thing on screen any more.
  SUSPENDED_BY_USER
}
```

Inside `model AiConversation`, after `pinned Boolean @default(false)`:

```prisma
  status      AiConversationStatus @default(ACTIVE)
  suspendedAt DateTime?            @db.Timestamptz(6)
```

- [ ] **Step 2: Write the migration**

Create `prisma/migrations/20260912020000_ai_conversation_status/migration.sql`:

```sql
-- Panic suspends a conversation rather than deleting it: the user asked for a
-- way out of the screen, not a way to lose their history.
CREATE TYPE "AiConversationStatus" AS ENUM ('ACTIVE', 'SUSPENDED_BY_USER');

ALTER TABLE "ai_conversations"
  ADD COLUMN "status" "AiConversationStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "suspendedAt" TIMESTAMPTZ(6);
```

- [ ] **Step 3: Apply it**

Stop the dev server, then:

```bash
npx prisma migrate deploy && npx prisma generate && npm run db:check
```

Expected: applied, generated, drift check clean.

- [ ] **Step 4: Write the failing test**

Create `__tests__/panic-suspend.test.ts`:

```ts
import { suspendConversations } from '@/lib/panic'

jest.mock('@/lib/prisma', () => ({
  prisma: { aiConversation: { updateMany: jest.fn() } },
}))
import { prisma } from '@/lib/prisma'

beforeEach(() => jest.clearAllMocks())

describe('suspendConversations', () => {
  it('scopes the update to the calling user', async () => {
    ;(prisma.aiConversation.updateMany as jest.Mock).mockResolvedValue({ count: 2 })
    await suspendConversations('user-1', undefined)
    const arg = (prisma.aiConversation.updateMany as jest.Mock).mock.calls[0][0]
    expect(arg.where.userId).toBe('user-1')
    expect(arg.data.status).toBe('SUSPENDED_BY_USER')
  })

  it('narrows to one conversation when an id is given', async () => {
    ;(prisma.aiConversation.updateMany as jest.Mock).mockResolvedValue({ count: 1 })
    await suspendConversations('user-1', 'conv-9')
    const arg = (prisma.aiConversation.updateMany as jest.Mock).mock.calls[0][0]
    expect(arg.where).toMatchObject({ userId: 'user-1', id: 'conv-9' })
  })

  it('never issues an update without a userId in the where clause', async () => {
    ;(prisma.aiConversation.updateMany as jest.Mock).mockResolvedValue({ count: 0 })
    await suspendConversations('user-1', 'conv-9')
    const arg = (prisma.aiConversation.updateMany as jest.Mock).mock.calls[0][0]
    expect(Object.keys(arg.where)).toContain('userId')
  })
})
```

- [ ] **Step 5: Run test to verify it fails**

Run: `npx jest panic-suspend -i`
Expected: FAIL — `Cannot find module '@/lib/panic'`

- [ ] **Step 6: Create `src/lib/panic.ts` and the route**

`src/lib/panic.ts`:

```ts
import { prisma } from '@/lib/prisma'

/**
 * Marks the caller's conversations suspended.
 *
 * userId is always in the where clause. An id-only update would let anyone
 * suspend anyone's thread by guessing a cuid.
 */
export async function suspendConversations(
  userId: string,
  conversationId: string | undefined
): Promise<number> {
  const where = conversationId
    ? { userId, id: conversationId, status: 'ACTIVE' as const }
    : { userId, status: 'ACTIVE' as const }

  const result = await prisma.aiConversation.updateMany({
    where,
    data: { status: 'SUSPENDED_BY_USER', suspendedAt: new Date() },
  })
  return result.count
}
```

`src/app/api/chatrestore/panic/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { suspendConversations } from '@/lib/panic'

/**
 * Fire-and-forget. The client has already swapped to the decoy view before
 * this is called, so nothing the user sees depends on the response -- which is
 * the only way the sub-50ms swap is real.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return NextResponse.json({ ok: true })

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!user) return NextResponse.json({ ok: true })

  let conversationId: string | undefined
  try {
    conversationId = (await req.json())?.conversationId
  } catch {
    conversationId = undefined
  }

  await suspendConversations(user.id, conversationId)
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 7: Run tests**

```bash
npx jest panic-suspend -i && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260912020000_ai_conversation_status src/lib/panic.ts src/app/api/chatrestore/panic/route.ts __tests__/panic-suspend.test.ts
git commit -m "Suspend conversations on panic instead of deleting them"
```

---

### Task 11: The panic anchor and the decoy view

Fixes finding F2 by deleting the red pulsing button.

**Files:**
- Create: `src/lib/panic-client.ts`
- Create: `src/components/chatrestore/PanicAnchor.tsx`
- Create: `src/app/(main)/readings/page.tsx`
- Delete: `src/components/coach/CrisisSOSButton.tsx`
- Modify: every importer of `CrisisSOSButton` (find with the grep in Step 1)
- Test: `__tests__/panic-client.test.ts`

**Interfaces:**
- Consumes: `POST /api/chatrestore/panic` from Task 10.
- Produces: `function purgeChatState(storage: Storage[]): void`, `<PanicAnchor conversationId?: string />`

- [ ] **Step 1: Find every CrisisSOSButton call site**

```bash
grep -rn "CrisisSOSButton" src
```

Record the list. Each one gets `<PanicAnchor />` in its place.

- [ ] **Step 2: Write the failing test**

Create `__tests__/panic-client.test.ts`:

```ts
import { purgeChatState, CHAT_STORAGE_PREFIXES } from '@/lib/panic-client'

function fakeStorage(entries: Record<string, string>): Storage {
  const map = new Map(Object.entries(entries))
  return {
    get length() {
      return map.size
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  } as Storage
}

describe('purgeChatState', () => {
  it('removes chat keys', () => {
    const s = fakeStorage({ 'chatrestore:draft': 'he hit me', 'myvow-chat:last': 'x' })
    purgeChatState([s])
    expect(s.getItem('chatrestore:draft')).toBeNull()
    expect(s.getItem('myvow-chat:last')).toBeNull()
  })

  it('leaves unrelated keys alone', () => {
    const s = fakeStorage({ theme: 'dark', 'chatrestore:draft': 'x' })
    purgeChatState([s])
    expect(s.getItem('theme')).toBe('dark')
  })

  it('survives a storage that throws', () => {
    const hostile = {
      get length() {
        throw new Error('blocked')
      },
    } as unknown as Storage
    expect(() => purgeChatState([hostile])).not.toThrow()
  })

  it('purges every storage it is given', () => {
    const a = fakeStorage({ 'chatrestore:draft': 'x' })
    const b = fakeStorage({ 'myvow-chat:y': 'x' })
    purgeChatState([a, b])
    expect(a.length).toBe(0)
    expect(b.length).toBe(0)
  })

  it('declares the prefixes it purges', () => {
    expect(CHAT_STORAGE_PREFIXES.length).toBeGreaterThan(0)
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx jest panic-client -i`
Expected: FAIL — `Cannot find module '@/lib/panic-client'`

- [ ] **Step 4: Create `src/lib/panic-client.ts`**

```ts
/** Key prefixes holding anything conversational. */
export const CHAT_STORAGE_PREFIXES = ['chatrestore:', 'myvow-chat:', 'ai-conversation:']

/**
 * Clears chat keys from the given storages.
 *
 * Wrapped in try/catch per storage: a private window or a browser set to block
 * site data throws on access, and a panic control that throws is a panic
 * control that does not work.
 */
export function purgeChatState(storages: Storage[]): void {
  for (const storage of storages) {
    try {
      const doomed: string[] = []
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i)
        if (key && CHAT_STORAGE_PREFIXES.some((p) => key.startsWith(p))) doomed.push(key)
      }
      doomed.forEach((k) => storage.removeItem(k))
    } catch {
      // Nothing to do, and nothing to report to a user who is mid-panic.
    }
  }
}
```

- [ ] **Step 5: Create `src/components/chatrestore/PanicAnchor.tsx`**

```tsx
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { purgeChatState } from '@/lib/panic-client'
import { DecoyReadings } from '@/components/chatrestore/DecoyReadings'

/**
 * The safe-room control.
 *
 * Replaces CrisisSOSButton, which was a fixed red pulsing button captioned
 * "Crisis SOS" -- on a monitored device that announced to an abusive partner
 * exactly what the user was doing. This is a small gold cross with no caption.
 *
 * Order matters. The decoy renders from state first and blocks on nothing; the
 * network call goes last, unawaited. A swap that waits on a request is a swap
 * that takes as long as the request.
 */
export function PanicAnchor({ conversationId }: { conversationId?: string }) {
  const [panicked, setPanicked] = useState(false)
  const escapes = useRef<number[]>([])

  const trigger = useCallback(() => {
    setPanicked(true)

    purgeChatState([window.localStorage, window.sessionStorage])
    try {
      indexedDB.deleteDatabase('myvow-chat')
    } catch {
      /* not fatal */
    }

    // Back must not restore the chat view.
    try {
      window.history.replaceState({}, '', '/readings')
    } catch {
      /* not fatal */
    }

    void fetch('/api/chatrestore/panic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId }),
      keepalive: true,
    }).catch(() => {})
  }, [conversationId])

  // Double-Escape, for someone who cannot look at the screen to aim.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      const now = Date.now()
      escapes.current = [...escapes.current.filter((t) => now - t < 600), now]
      if (escapes.current.length >= 2) trigger()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [trigger])

  if (panicked) return <DecoyReadings />

  return (
    <button
      onClick={trigger}
      aria-label="Daily readings"
      title="Daily readings"
      className="fixed bottom-6 right-6 z-40 rounded-full p-3 text-[#b8963f]/70 transition-opacity hover:opacity-100 opacity-60"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M10.5 2h3v6h6v3h-6v11h-3V11h-6V8h6V2z" />
      </svg>
    </button>
  )
}
```

- [ ] **Step 6: Create the decoy**

Create `src/components/chatrestore/DecoyReadings.tsx` exporting `DecoyReadings`, and `src/app/(main)/readings/page.tsx` rendering the same component, so the URL the panic pushes is a real page rather than a dead route:

```tsx
// src/components/chatrestore/DecoyReadings.tsx
export function DecoyReadings() {
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  return (
    <div className="fixed inset-0 z-[100] overflow-auto bg-white p-8">
      <h1 className="text-2xl font-semibold">Daily Readings &amp; Community Calendar</h1>
      <p className="mt-1 text-sm text-neutral-500">{today}</p>
      <ul className="mt-6 space-y-3 text-sm">
        <li>Morning Devotional: &ldquo;Walking in Faith and Patience&rdquo;</li>
        <li>Upcoming: Autumn Fellowship Picnic, Saturday</li>
        <li>Parish Announcements &amp; Office Hours</li>
      </ul>
    </div>
  )
}
```

```tsx
// src/app/(main)/readings/page.tsx
import { DecoyReadings } from '@/components/chatrestore/DecoyReadings'

export default function ReadingsPage() {
  return <DecoyReadings />
}
```

- [ ] **Step 7: Replace every CrisisSOSButton usage and delete it**

For each file from Step 1, swap the import and the element, then:

```bash
git rm src/components/coach/CrisisSOSButton.tsx
grep -rn "CrisisSOSButton" src
```

Expected: the grep returns nothing.

- [ ] **Step 8: Run tests**

```bash
npx jest panic-client -i && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "Replace the red crisis button with a discreet panic anchor"
```

---

### Task 12: Session expiry, and documenting the assessment

Fixes finding F4.

**Files:**
- Modify: `src/lib/auth.ts:131`
- Modify: `docs/PRE-LAUNCH-CHECKLIST.md`

- [ ] **Step 1: Set an explicit maxAge**

In `src/lib/auth.ts`, replace:

```ts
  session: { strategy: 'jwt' },
```

with:

```ts
  // HIPAA 164.312(a)(2)(iii) (automatic logoff) is an *addressable*
  // specification: assess it, then either implement it or document why not.
  // It was neither -- no maxAge meant NextAuth's 30-day default with no idle
  // expiry at all on sessions that reach PHI. Twelve hours covers a normal
  // day of use; updateAge slides the window on activity, so an active user is
  // not signed out mid-conversation.
  session: { strategy: 'jwt', maxAge: 12 * 60 * 60, updateAge: 60 * 60 },
```

- [ ] **Step 2: Record the assessment**

Append to `docs/PRE-LAUNCH-CHECKLIST.md`:

```markdown
### Automatic logoff — §164.312(a)(2)(iii)

Addressable, and implemented rather than waived. Sessions carry a 12-hour
`maxAge` with a 1-hour `updateAge` (`src/lib/auth.ts`), so an idle session
expires within a working day while an active one slides. Twelve hours was
chosen over a shorter window because the product is used in crisis, and
signing someone out mid-disclosure is its own harm.

The panic control (`PanicAnchor`) is deliberately *not* a logoff: it suspends
the conversation and swaps the view while leaving authentication intact.
Re-opening counseling content requires a passkey tap. No statute requires a
user-initiated panic control to terminate a session.
```

- [ ] **Step 3: Verify sign-in still works**

Against the already-running dev server (do not start a second one), sign in and confirm the session cookie is issued and the dashboard renders.

- [ ] **Step 4: Commit**

```bash
git add src/lib/auth.ts docs/PRE-LAUNCH-CHECKLIST.md
git commit -m "Set an explicit session lifetime and record the HIPAA assessment"
```

---

### Task 13: Passkey re-entry for counseling content

**Files:**
- Modify: `src/components/auth/PasskeyGate.tsx` (read first; reuse, do not fork)
- Modify: `src/app/(main)/chatrestore/page.tsx` (require a fresh passkey assertion when the conversation is suspended)
- Test: `__tests__/reentry-gate.test.ts`

**Interfaces:**
- Consumes: `AiConversation.status` from Task 10.
- Produces: `function requiresReentry(conversation: { status: string } | null, passkeyVerifiedAt: number | null, now?: number): boolean`

- [ ] **Step 1: Read the existing passkey gate**

```bash
cat src/components/auth/PasskeyGate.tsx
```

Reuse its assertion flow. Do not write a second WebAuthn implementation.

- [ ] **Step 2: Write the failing test**

Create `__tests__/reentry-gate.test.ts`:

```ts
import { requiresReentry, REENTRY_WINDOW_MS } from '@/lib/reentry'

const NOW = 1_700_000_000_000

describe('requiresReentry', () => {
  it('is false for an active conversation', () => {
    expect(requiresReentry({ status: 'ACTIVE' }, NOW - 1000, NOW)).toBe(false)
  })

  it('is true for a suspended conversation with no recent assertion', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, null, NOW)).toBe(true)
  })

  it('is false when the passkey assertion is inside the window', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - 1000, NOW)).toBe(false)
  })

  it('is true when the assertion has aged out', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - REENTRY_WINDOW_MS - 1, NOW)).toBe(
      true
    )
  })

  it('is false when there is no conversation to protect', () => {
    expect(requiresReentry(null, null, NOW)).toBe(false)
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx jest reentry-gate -i`
Expected: FAIL — `Cannot find module '@/lib/reentry'`

- [ ] **Step 4: Create `src/lib/reentry.ts`**

```ts
/** How long one passkey assertion keeps counseling content open. */
export const REENTRY_WINDOW_MS = 5 * 60 * 1000

/**
 * Whether re-opening this conversation needs a passkey tap.
 *
 * Only suspended threads are gated. The decoy defends against someone reading
 * over a shoulder; this defends against someone picking the unlocked phone up
 * afterwards. Everything outside counseling stays open, because the user
 * asked not to be signed out.
 */
export function requiresReentry(
  conversation: { status: string } | null,
  passkeyVerifiedAt: number | null,
  now: number = Date.now()
): boolean {
  if (!conversation) return false
  if (conversation.status !== 'SUSPENDED_BY_USER') return false
  if (passkeyVerifiedAt === null) return true
  return now - passkeyVerifiedAt > REENTRY_WINDOW_MS
}
```

- [ ] **Step 5: Wire it into the chat page**

In `src/app/(main)/chatrestore/page.tsx`, load the conversation's `status`, call `requiresReentry`, and render the existing `PasskeyGate` instead of the chat when it returns true. On success, set `status` back to `ACTIVE`, clear `suspendedAt`, and render the conversation from its existing messages — the user resumes where they stopped.

- [ ] **Step 6: Run tests**

```bash
npx jest reentry-gate -i && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 7: Commit**

```bash
git add src/lib/reentry.ts src/app/\(main\)/chatrestore/page.tsx __tests__/reentry-gate.test.ts
git commit -m "Require a passkey tap to reopen a suspended conversation"
```

---

### Task 14: Full-suite green

- [ ] **Step 1: Run the whole suite**

```bash
npm test
```

Expected: every suite passes. Per `jest.config.js` this is already serial (`maxWorkers: 1`).

- [ ] **Step 2: Typecheck and lint**

```bash
npm run typecheck && npm run lint
```

- [ ] **Step 3: Confirm no drift**

```bash
npm run db:check
```

- [ ] **Step 4: Fix anything red, then commit**

```bash
git add -A
git commit -m "Green the suite after the triage shield changes"
```
