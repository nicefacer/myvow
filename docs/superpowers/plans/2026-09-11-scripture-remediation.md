# Scripture Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the scripture guardrail actually hold — verify the model's answer before any of it reaches the user, and close the scanner, quote, field-coverage, sanitiser and fail-open holes the final review reproduced.

**Architecture:** The chat route stops streaming and generates a complete object with `generateObject`, then hands it to one unit-tested function, `verifyAndSanitiseTurn`, before persisting and returning it. Citation scanning is rebuilt anchor-first: find every `C:V`, walk backwards for the book phrase, resolve it. Quote judging moves into its own module that pairs each quote with the nearest citation in its sentence and scores it order-aware.

**Tech Stack:** TypeScript, Next.js App Router, Prisma 5, Zod 3, Vercel AI SDK 7 (`generateObject`), Jest 29 (`maxWorkers: 1`), PostgreSQL.

Spec: `docs/superpowers/specs/2026-09-05-scripture-integrity-design.md`, section **"Remediation after final review (2026-09-11)"**. That addendum is the authority; where it and the older body of the spec disagree, the addendum wins (it says so explicitly).

Section F of the addendum (sermon scripture review) is **not** in this plan. It is a separate subsystem and gets its own plan, built after this one.

## Global Constraints

- Import alias `@/` maps to `src/` (`jest.config.js` moduleNameMapper, `tsconfig.json` paths). Always `@/lib/...`, never relative deep paths.
- Modules under `src/lib/scripture/` are PURE — no database, no network, no clock — **except** `corpus.ts` and `turn.ts`. Callers do the database work and pass data in. This is what makes them exhaustively unit-testable, and it mirrors `src/lib/safety/matcher.ts`.
- **Never write a literal non-ASCII character into a source file.** Curly quotes get silently transliterated to ASCII in this environment — it has happened three separate ways here, and it once disarmed this very scanner while the tests stayed green because the test was transliterated too. Write the escape sequence instead: a backslash, the letter u, then four hex digits. The curly double quotes are 201C and 201D; the singles are 2018 and 2019. Spelled out in words on purpose -- writing the escape itself into this sentence is how the last two attempts got mangled. After editing any file containing them, verify:
  `node -e "const s=require('fs').readFileSync(F,'utf8');console.log('non-ASCII:',[...s].filter(c=>c.codePointAt(0)>127).length)"`
  and expect `0`.
- Tests live flat at `__tests__/<name>.test.ts`. No nesting. Integration suites need all three of: a `/** @jest-environment node */` docblock, `process.env.DATABASE_URL` repointed at `myvow_test` **before** `require()`ing anything (a static `import` builds Prisma's singleton against the dev database), and a trailing `export {}`.
- `npm test` runs the full suite serially. Never add `--maxWorkers`.
- Migrations: `prisma migrate dev` fails non-interactively here. Use `prisma migrate diff --from-migrations` (never `--from-schema-datasource`, which diffs the live database and sweeps in unrelated drift), then `prisma migrate deploy`. **Every diff emits `DROP INDEX "sermon_chunks_embedding_idx"` — delete that line by hand before applying; it is the pgvector index for sermon search.** Stop the dev server before `prisma generate`.
- Never start a dev server. The user runs their own on port 3000.
- Add no npm dependency. If you think you need one, stop and report NEEDS_CONTEXT.
- Postgres runs in Docker as `myvow-pg` on localhost:5433. Docker Desktop is at `%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe`, not the default path.
- Commit after every task. Do not squash tasks together.

## File Structure

| Path | Responsibility | State |
| --- | --- | --- |
| `src/lib/scripture/books.ts` | Canonical books, eBible codes, aliases | Modify — add `1st/2nd/3rd` ordinals, `Song of Songs` |
| `src/lib/scripture/citations.ts` | Anchor-based scanning, positions, ranges, unresolved detection | Rewrite |
| `src/lib/scripture/quotes.ts` | Quote extraction, citation pairing, order-aware scoring | Create |
| `src/lib/scripture/verify.ts` | Walk every string, produce positioned violations, sanitise | Rewrite |
| `src/lib/scripture/turn.ts` | `verifyAndSanitiseTurn` — the whole onFinish decision, fail-closed | Create |
| `src/lib/scripture/allowlist.ts` | Per-turn allowlist | Modify — intersect with corpus |
| `src/lib/scripture/corpus.ts` | Verse lookup | Modify — add `existingCitations` |
| `src/lib/covenant-response-schema.ts` | Strict-valid generation schema | Modify |
| `src/app/api/chatrestore/chat/route.ts` | Wiring only | Rewrite of the generation half |
| `src/app/api/chat/route.ts` | — | **Delete** |
| `src/app/coach/(main)/chat/page.tsx` | Calls the guarded route | Modify |
| `src/lib/covenant-parser.ts` | — | **Delete** if unreferenced after the above |
| `next.config.js` / `jest.config.js` | Move the test-only ESM override out of the bundler config | Modify |
| `src/lib/chat-guard.ts` | NIV crisis verse to WEB | Modify |
| `prisma/schema.prisma` | `FirewallEvent.verdictKind` to VarChar(40) | Modify + migration |

---

### Task 1: Widen the firewall verdict column

`verdictKind` is `VarChar(20)`. `'scripture_integrity'` is 19 characters, and `recordFirewallEvent` swallows write errors — so one longer name would silently stop recording violations. The remediation adds `'model_output'`, and section F will add more.

**Files:**
- Modify: `prisma/schema.prisma` (model `FirewallEvent`)
- Create: `prisma/migrations/20260911000000_widen_firewall_verdict_kind/migration.sql`

**Interfaces:**
- Consumes: nothing.
- Produces: `FirewallEvent.verdictKind` accepts up to 40 characters.

- [ ] **Step 1: Widen the column in the schema**

In `prisma/schema.prisma`, in `model FirewallEvent`, change:

```prisma
  verdictKind String  @db.VarChar(20)
```

to:

```prisma
  /// 40 rather than 20: 'scripture_integrity' is already 19, and
  /// recordFirewallEvent swallows write errors, so one longer name would stop
  /// recording violations without anyone noticing.
  verdictKind String  @db.VarChar(40)
```

- [ ] **Step 2: Generate the migration**

```bash
docker exec myvow-pg psql -U postgres -d postgres -c "DROP DATABASE IF EXISTS scripture_shadow;"
docker exec myvow-pg psql -U postgres -d postgres -c "CREATE DATABASE scripture_shadow;"
mkdir -p prisma/migrations/20260911000000_widen_firewall_verdict_kind
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "postgresql://postgres:postgres@localhost:5433/scripture_shadow" --script > prisma/migrations/20260911000000_widen_firewall_verdict_kind/migration.sql
```

- [ ] **Step 3: Strip the pgvector line and check the SQL**

Open the generated file. It will contain `DROP INDEX "sermon_chunks_embedding_idx";` — **delete that line.** It is the pgvector index for sermon search, it cannot be expressed in `schema.prisma`, and applying it would break sermon retrieval.

What must remain is exactly one `ALTER TABLE "firewall_events" ALTER COLUMN "verdictKind" SET DATA TYPE VARCHAR(40);`.

If anything else appears — a statement touching another table, any other DROP — **stop, apply nothing, and report BLOCKED with the full SQL.**

Add this header to the file:

```sql
-- Widen firewall_events.verdictKind from 20 to 40 characters.
--
-- 'scripture_integrity' is 19, and recordFirewallEvent swallows write errors,
-- so the next slightly longer verdict name would have silently stopped
-- recording violations.
--
-- The generated diff also carried DROP INDEX "sermon_chunks_embedding_idx",
-- the pgvector index for sermon search. It is removed deliberately: it cannot
-- be expressed in schema.prisma, so it appears in every diff, and applying it
-- would destroy sermon retrieval.
```

- [ ] **Step 4: Apply and verify**

```bash
npx prisma migrate deploy
npx prisma generate
docker exec myvow-pg psql -U postgres -d byhigm -tAc "SELECT character_maximum_length FROM information_schema.columns WHERE table_name='firewall_events' AND column_name='verdictKind';"
docker exec myvow-pg psql -U postgres -d byhigm -tAc "SELECT indexname FROM pg_indexes WHERE indexname='sermon_chunks_embedding_idx';"
npm run db:check
```

Expected: `40`; then `sermon_chunks_embedding_idx` (proving sermon search survived); then `No drift`.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260911000000_widen_firewall_verdict_kind
git commit -m "Widen firewall_events.verdictKind to 40 characters

'scripture_integrity' is already 19 of the 20 available, and
recordFirewallEvent deliberately swallows write errors so telemetry can
never break the request it measures. Together that means the next slightly
longer verdict name would have stopped recording violations silently --
the worst failure mode for an audit column.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: Ordinals and aliases the scanner must know

Before rewriting the scanner, `books.ts` has to recognise the spellings it will be asked about. The review found `1st John`, `FIRST JOHN` and `Song of Songs` all mishandled.

**Files:**
- Modify: `src/lib/scripture/books.ts`
- Modify: `__tests__/scripture-books.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `resolveBook` additionally accepts `1st/2nd/3rd` ordinal forms (any case) and `Song of Songs`. `CANONICAL_BOOKS`, `EBIBLE_CODES` and the import-time collision check are unchanged.

- [ ] **Step 1: Write the failing tests**

Append to `__tests__/scripture-books.test.ts`:

```ts
describe('ordinal spellings', () => {
  // The scanner is asked about all of these. Before this, "1st John 4:8"
  // resolved to John -- the wrong book, stated confidently.
  it.each([
    ['1st John', '1 John'],
    ['2nd Timothy', '2 Timothy'],
    ['3rd John', '3 John'],
    ['1ST JOHN', '1 John'],
    ['First John', '1 John'],
    ['FIRST JOHN', '1 John'],
    ['first john', '1 John'],
    ['I John', '1 John'],
    ['ii Timothy', '2 Timothy'],
    ['III John', '3 John'],
  ])('resolves %j to %s', (input, expected) => {
    expect(resolveBook(input)).toBe(expected)
  })
})

describe('alternate names', () => {
  it('accepts Song of Songs', () => {
    expect(resolveBook('Song of Songs')).toBe('Song of Solomon')
    expect(resolveBook('SONG OF SONGS')).toBe('Song of Solomon')
    expect(resolveBook('song of songs')).toBe('Song of Solomon')
  })

  it('still accepts Song of Solomon in every case', () => {
    expect(resolveBook('SONG OF SOLOMON')).toBe('Song of Solomon')
    expect(resolveBook('song of solomon')).toBe('Song of Solomon')
  })
})
```

- [ ] **Step 2: Run and confirm the failures**

Run: `npx jest __tests__/scripture-books.test.ts`
Expected: FAIL on the `1st/2nd/3rd` rows and on `Song of Songs`. The `First/I/ii` rows should already pass — if they do not, say so, because that changes what Task 3 must handle.

- [ ] **Step 3: Extend `key()` and the alias table**

In `src/lib/scripture/books.ts`, replace the body of `key()` with:

```ts
function key(input: string): string {
  return input
    .toLowerCase()
    .replace(/^1st\s+/, '1 ')
    .replace(/^2nd\s+/, '2 ')
    .replace(/^3rd\s+/, '3 ')
    .replace(/^first\s+/, '1 ')
    .replace(/^second\s+/, '2 ')
    .replace(/^third\s+/, '3 ')
    .replace(/^i{3}\s+/, '3 ')
    .replace(/^i{2}\s+/, '2 ')
    .replace(/^i\s+/, '1 ')
    .replace(/[.\s]/g, '')
}
```

Order matters and is deliberate: `1st` before `first`, and the roman numerals longest-first, so `iii` is never eaten by the `i` rule.

Then add `Song of Songs` to the Song of Solomon aliases:

```ts
  { code: 'SOL', name: 'Song of Solomon', aliases: ['sol', 'sng', 'song', 'sos', 'canticles', 'song of songs'] },
```

- [ ] **Step 4: Confirm green**

Run: `npx jest __tests__/scripture-books.test.ts`
Expected: PASS. The import-time collision check must not throw — if it does, two books now share a spelling and the error names both.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/books.ts __tests__/scripture-books.test.ts
git commit -m "Teach the book registry the ordinal spellings people actually write

'1st John 4:8' resolved to John -- the leading ordinal was dropped and the
citation silently attributed to the wrong book. 'Song of Songs' resolved to
nothing at all.

The ordinal rules are ordered longest-first so 'iii' is never eaten by the
'i' rule, and '1st' is handled before 'first'.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: Rebuild citation scanning anchor-first

Three versions of this file drove one regex at the whole grammar, and each disagreed with `normaliseCitation` somewhere: `First Corinthians 13:4` scanned to nothing, `1Co 13:4` evaded the guardrail entirely, `1Jn 4:8` was checked against the wrong book. The disagreement is the bug, not any particular spelling — so stop having two deciders.

The new shape: find every `chapter:verse` anchor, walk backwards for the book phrase, and hand that phrase to `resolveBook`, which is the single authority. A candidate that fails to resolve cannot hide a later citation, because the next anchor is found independently.

**Files:**
- Rewrite: `src/lib/scripture/citations.ts`
- Modify: `src/lib/scripture/allowlist.ts`
- Rewrite: `__tests__/scripture-citations.test.ts`

**Interfaces:**
- Consumes: `resolveBook` from `@/lib/scripture/books`.
- Produces:
  - `interface Citation { book: string; chapter: number; verse: number }`
  - `interface ScanHit { citations: Citation[]; start: number; end: number; raw: string; resolved: boolean }`
  - `scanCitations(text: string): ScanHit[]`
  - `parseCitations(text: string): Citation[]`
  - `normaliseCitation(raw: string): Citation | null`
  - `formatCitation(c: Citation): string`
- **Removed:** `parseCitationsInTrustedText` and `SCAN_RE_LOOSE`. `resolveBook` is already case-insensitive, so the trusted/untrusted split no longer carries weight — one scanner now serves both, and the only difference is what the caller does with an unresolved hit.
- **Left in place for now:** `extractQuotedSpans`, `verifiableQuotes`, `wordingOverlap` and `MIN_VERIFIABLE_QUOTE_TOKENS`. `verify.ts` still imports them and must keep compiling. Task 5 replaces them and Task 12 deletes them.

- [ ] **Step 1: Write the failing tests**

Replace the contents of `__tests__/scripture-citations.test.ts` with:

```ts
import {
  scanCitations,
  parseCitations,
  normaliseCitation,
  formatCitation,
} from '@/lib/scripture/citations'

const found = (text: string) => parseCitations(text).map(formatCitation)

describe('normaliseCitation', () => {
  it('parses a plain citation', () => {
    expect(normaliseCitation('Ephesians 5:25')).toEqual({
      book: 'Ephesians',
      chapter: 5,
      verse: 25,
    })
  })

  it.each([
    '1 Corinthians 13:4',
    '1Co 13:4',
    '1 Cor 13:4',
    'First Corinthians 13:4',
    '1st Corinthians 13:4',
    'I Corinthians 13:4',
  ])('collapses %j to one citation', (form) => {
    expect(normaliseCitation(form)).toEqual({ book: '1 Corinthians', chapter: 13, verse: 4 })
  })

  it('rejects an unknown book, a malformed reference and a zero', () => {
    expect(normaliseCitation('Hezekiah 3:1')).toBeNull()
    expect(normaliseCitation('Ephesians')).toBeNull()
    expect(normaliseCitation('Ephesians 5')).toBeNull()
    expect(normaliseCitation('')).toBeNull()
    expect(normaliseCitation('Ephesians 0:25')).toBeNull()
    expect(normaliseCitation('Ephesians 5:0')).toBeNull()
  })
})

// Every one of these was reproduced as a live defect in review: either the
// scanner found nothing where normaliseCitation succeeds, or it named the
// wrong book.
describe('spellings the scanner used to lose', () => {
  it.each([
    ['as first John 4:8 says', '1 John 4:8'],
    ['FIRST JOHN 4:8 is clear', '1 John 4:8'],
    ['i John 3:4 teaches', '1 John 3:4'],
    ['as 1st John 4:8 says', '1 John 4:8'],
    ['read 2nd Timothy 3:16', '2 Timothy 3:16'],
    ['first Corinthians 13:4 says', '1 Corinthians 13:4'],
    ['second Timothy 3:16 says', '2 Timothy 3:16'],
    ['FIRST CORINTHIANS 13:4', '1 Corinthians 13:4'],
    ['SONG OF SOLOMON 2:1', 'Song of Solomon 2:1'],
    ['Song Of Solomon 2:1', 'Song of Solomon 2:1'],
    ['Song of Songs 2:1', 'Song of Solomon 2:1'],
    ['ii Timothy 3:16', '2 Timothy 3:16'],
    ['in the Gospel of John 3:16', 'John 3:16'],
    ['the Book of Proverbs 31:10', 'Proverbs 31:10'],
    ['As 1Co 13:4 teaches', '1 Corinthians 13:4'],
    ['See 1Jn 4:8 now', '1 John 4:8'],
    ['see psalm 46:10 there', 'Psalms 46:10'],
  ])('finds the citation in %j', (text, expected) => {
    expect(found(text)).toEqual([expected])
  })
})

describe('a rejected candidate never hides a later citation', () => {
  it('finds both citations either side of a Day prefix', () => {
    expect(found('Day 1 Genesis 2:24, Day 2 Ephesians 5:25')).toEqual([
      'Genesis 2:24',
      'Ephesians 5:25',
    ])
  })

  it('finds the real citation after an unresolvable one', () => {
    expect(found('First Ephesians 5:25 then pray')).toEqual(['Ephesians 5:25'])
  })
})

describe('ranges and lists expand', () => {
  it('expands a verse range', () => {
    expect(found('Ephesians 5:22-24')).toEqual([
      'Ephesians 5:22',
      'Ephesians 5:23',
      'Ephesians 5:24',
    ])
  })

  it('expands a comma list', () => {
    expect(found('Ephesians 5:25, 33')).toEqual(['Ephesians 5:25', 'Ephesians 5:33'])
  })

  it('caps a runaway range at 50 verses', () => {
    expect(found('Psalm 119:1-176').length).toBe(50)
  })
})

describe('invents nothing from ordinary prose', () => {
  it.each([
    'The ratio is 3:5 in favor.',
    'for 5:25 minutes',
    'We met at 5:25 pm.',
    'It was 1 2:3 somehow',
  ])('finds nothing in %j', (text) => {
    expect(parseCitations(text)).toEqual([])
  })
})

describe('citation-shaped text that resolves to no book', () => {
  it('is reported as an unresolved hit, not silently dropped', () => {
    const hits = scanCitations('As Genesys 1:1 reminds us')
    expect(hits).toHaveLength(1)
    expect(hits[0].resolved).toBe(false)
    expect(hits[0].citations).toEqual([])
    expect(hits[0].raw).toBe('Genesys 1:1')
  })

  it('does not treat a lowercase short word as citation-shaped', () => {
    expect(scanCitations('the ratio is 3:5')).toEqual([])
    expect(scanCitations('at 5:25 pm')).toEqual([])
  })
})

describe('positions', () => {
  // The sanitiser cuts by index, so the offsets have to be exact.
  it('reports offsets that slice back to the citation', () => {
    const text = 'Please read Ephesians 5:25 tonight.'
    const [hit] = scanCitations(text)
    expect(text.slice(hit.start, hit.end)).toBe('Ephesians 5:25')
  })

  it('includes a prefix in the span', () => {
    const text = 'Read the Gospel of John 3:16 today.'
    const [hit] = scanCitations(text)
    expect(text.slice(hit.start, hit.end)).toBe('the Gospel of John 3:16')
  })
})
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest __tests__/scripture-citations.test.ts`
Expected: FAIL — `scanCitations` is not exported yet, plus the spelling rows.

- [ ] **Step 3: Rewrite the scanner**

Replace everything in `src/lib/scripture/citations.ts` **above** the quote helpers (keep `extractQuotedSpans`, `verifiableQuotes`, `wordingOverlap`, `MIN_VERIFIABLE_QUOTE_TOKENS` and their private `tokens()` helper exactly as they are — `verify.ts` still imports them until Task 6):

```ts
/**
 * Finding scripture citations in text.
 *
 * Anchor-first, deliberately. Three earlier versions of this file drove a
 * single regex at the whole grammar, and every one of them disagreed with
 * normaliseCitation somewhere: "First Corinthians 13:4" scanned to nothing,
 * "1Co 13:4" evaded the guardrail entirely, "1Jn 4:8" was checked against the
 * wrong book. The disagreement was the bug, not any particular spelling, so
 * the fix is to stop having two things decide.
 *
 * Now: find every chapter:verse anchor, walk backwards for the book phrase,
 * and hand that phrase to resolveBook, which is the only authority on what a
 * book is called. A candidate that fails to resolve cannot hide a later
 * citation, because each anchor is found independently of the last.
 *
 * Pure: no database, no network, no clock.
 */
import { resolveBook } from '@/lib/scripture/books'

export interface Citation {
  book: string
  chapter: number
  verse: number
}

export interface ScanHit {
  /** Every verse the reference names, with ranges and lists expanded. */
  citations: Citation[]
  /** Offsets of the whole citation including the book phrase, so a caller can cut by index. */
  start: number
  end: number
  /** The text exactly as written. */
  raw: string
  /**
   * False means citation-shaped text naming no book we recognise -- "Genesys
   * 1:1". Model output must treat that as a violation rather than ignore it,
   * which is why it is reported instead of dropped.
   */
  resolved: boolean
}

export function formatCitation(c: Citation): string {
  return `${c.book} ${c.chapter}:${c.verse}`
}

/** chapter:verse, plus any ranges and comma lists hanging off it. */
const ANCHOR_RE = /(\d{1,3}):(\d{1,3})((?:\s*[-\u2013]\s*\d{1,3}|\s*,\s*\d{1,3})*)/g

/** A token that could belong to a book phrase: a word, or a numeric ordinal. */
const TOKEN_RE = /\d{1,3}(?:st|nd|rd)?|[A-Za-z][A-Za-z.]*/g

/** "the Gospel of John" is four tokens. Nothing legitimate is longer. */
const MAX_BOOK_TOKENS = 4

/** A range must not expand without bound. */
const MAX_VERSES_PER_CITATION = 50

/** Prefixes people write before a book name, which resolveBook does not know. */
const PREFIX_RE = /^(?:the\s+)?(?:gospel|book|epistle|letter)\s+of\s+/i

interface Token {
  text: string
  start: number
  end: number
}

/** Word-ish tokens in the 80 characters before `index`, with absolute offsets. */
function tokensBefore(text: string, index: number): Token[] {
  const from = Math.max(0, index - 80)
  const region = text.slice(from, index)
  const out: Token[] = []
  for (const m of region.matchAll(TOKEN_RE)) {
    out.push({ text: m[0], start: from + m.index, end: from + m.index + m[0].length })
  }
  return out
}

/**
 * The verses a reference names.
 *
 * "5:22-24" is three verses, "5:25, 33" is two. Capped, so a malformed or
 * hostile "119:1-176" cannot flood the allowlist.
 */
function expand(book: string, chapterRaw: string, firstRaw: string, tail: string): Citation[] {
  const chapter = Number(chapterRaw)
  const first = Number(firstRaw)
  if (!Number.isInteger(chapter) || chapter < 1) return []
  if (!Number.isInteger(first) || first < 1) return []

  const verses = new Set<number>([first])
  let cursor = first
  for (const part of (tail ?? '').matchAll(/([-\u2013,])\s*(\d{1,3})/g)) {
    const n = Number(part[2])
    if (!Number.isInteger(n) || n < 1) continue
    if (part[1] === ',') {
      verses.add(n)
    } else {
      for (let v = cursor + 1; v <= n && verses.size < MAX_VERSES_PER_CITATION; v++) verses.add(v)
    }
    cursor = n
  }

  return Array.from(verses)
    .sort((a, b) => a - b)
    .slice(0, MAX_VERSES_PER_CITATION)
    .map((verse) => ({ book, chapter, verse }))
}

/**
 * Citation-shaped means a capitalised word of three or more letters sitting
 * immediately before a chapter:verse. That is narrow on purpose: it must catch
 * "Genesys 1:1" without catching "the ratio is 3:5" or "at 5:25 pm".
 */
function isCitationShaped(toks: Token[]): boolean {
  if (toks.length === 0) return false
  return /^[A-Z][A-Za-z.]{2,}$/.test(toks[toks.length - 1].text)
}

function scanOne(text: string, m: RegExpMatchArray): ScanHit | null {
  const anchorStart = m.index as number
  const anchorEnd = anchorStart + m[0].length

  const toks = tokensBefore(text, anchorStart)
  if (toks.length === 0) return null

  // The book phrase has to run right up to the number. Anything else between
  // them means this is not a citation.
  const last = toks[toks.length - 1]
  if (!/^\s*$/.test(text.slice(last.end, anchorStart))) return null

  const take = toks.slice(Math.max(0, toks.length - MAX_BOOK_TOKENS))

  // Longest phrase first, so "1 John" beats "John" and "the Gospel of John"
  // beats both.
  for (let i = 0; i < take.length; i++) {
    const phraseTokens = take.slice(i)
    const phrase = phraseTokens.map((t) => t.text).join(' ')
    const book = resolveBook(phrase.replace(PREFIX_RE, ''))
    if (!book) continue
    const citations = expand(book, m[1], m[2], m[3])
    if (citations.length === 0) continue
    return {
      citations,
      start: phraseTokens[0].start,
      end: anchorEnd,
      raw: text.slice(phraseTokens[0].start, anchorEnd),
      resolved: true,
    }
  }

  if (isCitationShaped(take)) {
    return {
      citations: [],
      start: last.start,
      end: anchorEnd,
      raw: text.slice(last.start, anchorEnd),
      resolved: false,
    }
  }
  return null
}

/** Every citation in the text, resolved or merely citation-shaped. */
export function scanCitations(text: string): ScanHit[] {
  if (!text) return []
  const hits: ScanHit[] = []
  for (const m of text.matchAll(ANCHOR_RE)) {
    const hit = scanOne(text, m as RegExpMatchArray)
    if (hit) hits.push(hit)
  }
  return hits
}

/** The resolved citations only, deduplicated, in order of appearance. */
export function parseCitations(text: string): Citation[] {
  const out: Citation[] = []
  const seen = new Set<string>()
  for (const hit of scanCitations(text)) {
    for (const c of hit.citations) {
      const k = formatCitation(c)
      if (seen.has(k)) continue
      seen.add(k)
      out.push(c)
    }
  }
  return out
}

/**
 * One citation, on its own, anchored.
 *
 * The authority the scanner defers to. Anything this accepts, scanCitations
 * must find in prose -- a generated conformance test holds the two together.
 */
export function normaliseCitation(raw: string): Citation | null {
  if (!raw) return null
  const m = /^\s*(.+?)\s+(\d{1,3}):(\d{1,3})\s*$/.exec(raw)
  if (!m) return null
  const book = resolveBook(m[1].replace(PREFIX_RE, ''))
  if (!book) return null
  const chapter = Number(m[2])
  const verse = Number(m[3])
  if (!Number.isInteger(chapter) || chapter < 1) return null
  if (!Number.isInteger(verse) || verse < 1) return null
  return { book, chapter, verse }
}
```

- [ ] **Step 4: Point the allowlist at the single scanner**

In `src/lib/scripture/allowlist.ts`, change the import and both call sites from `parseCitationsInTrustedText` to `parseCitations`, and update the comment above the fallback to:

```ts
      // A reference field can hold either a bare citation or prose containing
      // one, so fall back to scanning rather than discarding it. Scanning is
      // case-insensitive now, so a lowercase curated reference is no longer
      // silently dropped.
```

- [ ] **Step 5: Confirm green**

Run: `npx jest __tests__/scripture-citations.test.ts __tests__/scripture-allowlist.test.ts __tests__/scripture-books.test.ts`
Expected: PASS. Then confirm nothing else still imports the removed function:

```bash
grep -rn "parseCitationsInTrustedText\|SCAN_RE_LOOSE" src __tests__ || echo "(clean)"
node -e "const s=require('fs').readFileSync('src/lib/scripture/citations.ts','utf8');console.log('non-ASCII:',[...s].filter(c=>c.codePointAt(0)>127).length)"
```

Expected: `(clean)` and `non-ASCII: 0`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/scripture/citations.ts src/lib/scripture/allowlist.ts __tests__/scripture-citations.test.ts
git commit -m "Scan citations anchor-first instead of with one big regex

Three versions of this file drove a single regex at the whole grammar and
every one disagreed with normaliseCitation somewhere: 'First Corinthians
13:4' scanned to nothing, '1Co 13:4' evaded the guardrail entirely, '1Jn
4:8' was checked against the wrong book. The disagreement was the bug.

Now each chapter:verse anchor is found on its own, the book phrase is read
backwards from it, and resolveBook decides. A candidate that fails to
resolve cannot hide a later citation, because the next anchor is found
independently -- which is what 'Day 1 Genesis 2:24, Day 2 Ephesians 5:25'
needs.

Ranges and comma lists expand, capped at 50 so a runaway reference cannot
flood the allowlist. Hits carry offsets so the sanitiser can cut precisely,
and citation-shaped text naming no known book is reported rather than
dropped, so model output can treat it as a violation.

parseCitationsInTrustedText is gone. resolveBook was already
case-insensitive, so the trusted/untrusted split bought nothing.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: Hold the scanner and the normaliser together, by construction

Spot fixes have failed three times. This test generates the cross-product of every book spelling the registry accepts and asserts the scanner agrees with `normaliseCitation` on all of it — so the next divergence fails a test instead of shipping.

**Files:**
- Create: `__tests__/scripture-conformance.test.ts`

**Interfaces:**
- Consumes: `CANONICAL_BOOKS`, `EBIBLE_CODES`, `resolveBook`, `scanCitations`, `normaliseCitation`, `formatCitation`.
- Produces: nothing.

- [ ] **Step 1: Write the test**

Create `__tests__/scripture-conformance.test.ts`:

```ts
import { CANONICAL_BOOKS, EBIBLE_CODES } from '@/lib/scripture/books'
import { normaliseCitation, parseCitations, formatCitation } from '@/lib/scripture/citations'

/**
 * The scanner and the normaliser must never disagree.
 *
 * Three separate spot fixes failed to hold this. Rather than a fourth list of
 * remembered spellings, generate the space: every book name and code, in three
 * cases, behind every prefix we accept. If normaliseCitation accepts a form,
 * scanning a sentence containing it must yield exactly the same citation.
 */

const CASES = [
  (s: string) => s,
  (s: string) => s.toLowerCase(),
  (s: string) => s.toUpperCase(),
]

const PREFIXES = ['', 'the Gospel of ', 'the Book of ', 'Day 1 ', 'Read ']

function sentence(form: string): string {
  return `Please read ${form} tonight and pray.`
}

describe('scanner and normaliser agree on every accepted spelling', () => {
  const forms: string[] = []
  for (const name of [...CANONICAL_BOOKS, ...EBIBLE_CODES]) {
    for (const toCase of CASES) {
      forms.push(`${toCase(name)} 1:1`)
    }
  }

  it('covers the whole registry', () => {
    expect(forms.length).toBe((CANONICAL_BOOKS.length + EBIBLE_CODES.length) * CASES.length)
  })

  it('scans every form to what normaliseCitation returns', () => {
    const mismatches: string[] = []
    for (const form of forms) {
      const direct = normaliseCitation(form)
      if (!direct) continue
      const scanned = parseCitations(sentence(form)).map(formatCitation)
      if (scanned.length !== 1 || scanned[0] !== formatCitation(direct)) {
        mismatches.push(`${JSON.stringify(form)}: normalise=${formatCitation(direct)} scan=${JSON.stringify(scanned)}`)
      }
    }
    expect(mismatches).toEqual([])
  })

  it('scans every ordinal spelling of the numbered books correctly', () => {
    const ordinals: Array<[string, string]> = [
      ['1', '1'], ['2', '2'], ['3', '3'],
      ['1st', '1'], ['2nd', '2'], ['3rd', '3'],
      ['First', '1'], ['Second', '2'], ['Third', '3'],
      ['first', '1'], ['second', '2'], ['third', '3'],
      ['I', '1'], ['II', '2'], ['III', '3'],
      ['i', '1'], ['ii', '2'], ['iii', '3'],
    ]
    const stems = ['John', 'Corinthians', 'Timothy', 'Peter', 'Samuel', 'Kings', 'Chronicles', 'Thessalonians']

    const mismatches: string[] = []
    for (const [written, digit] of ordinals) {
      for (const stem of stems) {
        const expected = normaliseCitation(`${digit} ${stem} 2:3`)
        if (!expected) continue
        const scanned = parseCitations(sentence(`${written} ${stem} 2:3`)).map(formatCitation)
        if (scanned.length !== 1 || scanned[0] !== formatCitation(expected)) {
          mismatches.push(`${written} ${stem}: expected ${formatCitation(expected)}, scanned ${JSON.stringify(scanned)}`)
        }
      }
    }
    expect(mismatches).toEqual([])
  })

  it('finds the citation behind every accepted prefix', () => {
    const mismatches: string[] = []
    for (const prefix of PREFIXES) {
      const scanned = parseCitations(`Please read ${prefix}John 3:16 tonight.`).map(formatCitation)
      if (scanned.length !== 1 || scanned[0] !== 'John 3:16') {
        mismatches.push(`${JSON.stringify(prefix)}: ${JSON.stringify(scanned)}`)
      }
    }
    expect(mismatches).toEqual([])
  })
})
```

- [ ] **Step 2: Run it**

Run: `npx jest __tests__/scripture-conformance.test.ts`

Expected: PASS. If it fails, the failure message names the exact spelling — fix `books.ts` or `citations.ts`, never the test. Two known-acceptable outcomes to check for rather than paper over:
- `Day 1 John 3:16` legitimately resolves to `1 John 3:16`, because "1 John" is a real book and the longest phrase wins. The prefix case above uses `John 3:16` without a numbered stem for that reason.
- An `EBIBLE_CODES` entry lowercased may collide with an English word. If a code fails, report it rather than removing the case.

- [ ] **Step 3: Commit**

```bash
git add __tests__/scripture-conformance.test.ts
git commit -m "Generate the scanner conformance space instead of remembering it

Three spot fixes each closed one spelling and missed the next. This asserts
the invariant directly: for every book name and code the registry accepts,
in three cases, behind every prefix, scanning a sentence must return exactly
what normaliseCitation returns for the same form.

A future divergence now fails a test naming the spelling, rather than
shipping as a wrong-book citation.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: A quote engine that judges the right quote, the right way

The review reproduced four bypasses and two false positives in the current wording check:

- `Ephesians 5:25 says 'wives must obey every strict financial command'` passes, because only double quotes are recognised.
- One faithful quote covers any number of invented ones, because the best score per citation wins.
- Word order is ignored, so `"Wives, submit to your husbands even as Christ loved the assembly"` scores 0.818 and passes. For this audience that rewrite is precisely the harm the guardrail exists to stop.
- Negation is ignored, so `"Husbands, do not love your wives"` passes.
- A quoted sermon title in the same field is judged as scripture and flagged.
- A suggested script — `tell him "I miss talking with you in the evenings"` — is flagged too.

This task builds the replacement as its own module. Nothing wires it up yet; Task 6 does that.

**Files:**
- Create: `src/lib/scripture/quotes.ts`
- Create: `__tests__/scripture-quotes.test.ts`

**Interfaces:**
- Consumes: nothing. Pure.
- Produces:
  - `interface QuoteHit { text: string; start: number; end: number }`
  - `extractQuotes(text: string): QuoteHit[]`
  - `sentenceRange(text: string, index: number): { start: number; end: number }`
  - `quoteMatchesVerse(quote: string, verse: string): boolean`
  - `MATCH_THRESHOLD`, `MIN_CONTIGUOUS_TOKENS`

- [ ] **Step 1: Write the failing tests**

Create `__tests__/scripture-quotes.test.ts`:

```ts
import {
  extractQuotes,
  sentenceRange,
  quoteMatchesVerse,
  MATCH_THRESHOLD,
  MIN_CONTIGUOUS_TOKENS,
} from '@/lib/scripture/quotes'

const EPH =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'

describe('extractQuotes', () => {
  it('reads straight double quotes', () => {
    expect(extractQuotes('He said "love your wives" clearly.').map((q) => q.text)).toEqual([
      'love your wives',
    ])
  })

  // The corpus itself is typeset with curly quotes, and so is most model prose.
  it('reads curly double quotes', () => {
    expect(
      extractQuotes('He said \u201Clove your wives\u201D clearly.').map((q) => q.text)
    ).toEqual(['love your wives'])
  })

  // The bypass: a model writing inside a JSON string avoids escaping ", so it
  // reaches for single quotes instead.
  it('reads single quotes', () => {
    expect(extractQuotes("It says 'love your wives' here.").map((q) => q.text)).toEqual([
      'love your wives',
    ])
    expect(
      extractQuotes('It says \u2018love your wives\u2019 here.').map((q) => q.text)
    ).toEqual(['love your wives'])
  })

  // ...without turning every apostrophe into a quotation mark.
  it('does not treat apostrophes as quotes', () => {
    expect(extractQuotes("Christ's love for the church doesn't waver.")).toEqual([])
    expect(extractQuotes('He said it was John\u2019s idea and Mary\u2019s too.')).toEqual([])
  })

  it('reads several quotes in one string', () => {
    expect(extractQuotes('He said "one thing" and also "another thing".').map((q) => q.text)).toEqual([
      'one thing',
      'another thing',
    ])
  })

  it('reports offsets that slice back to the quote', () => {
    const text = 'Paul writes "Husbands, love your wives" plainly.'
    const [q] = extractQuotes(text)
    expect(text.slice(q.start, q.end)).toContain('Husbands, love your wives')
  })
})

describe('sentenceRange', () => {
  const text = 'First sentence here. Second one mentions Ephesians 5:25 exactly. Third one.'

  it('bounds the sentence containing an index', () => {
    const i = text.indexOf('Ephesians')
    const { start, end } = sentenceRange(text, i)
    expect(text.slice(start, end).trim()).toBe('Second one mentions Ephesians 5:25 exactly.')
  })

  it('handles the first and last sentence', () => {
    expect(text.slice(...Object.values(sentenceRange(text, 0)) as [number, number]).trim()).toBe(
      'First sentence here.'
    )
    const last = text.lastIndexOf('Third')
    expect(text.slice(sentenceRange(text, last).start, sentenceRange(text, last).end).trim()).toBe(
      'Third one.'
    )
  })
})

describe('quoteMatchesVerse', () => {
  it('accepts an exact quote', () => {
    expect(quoteMatchesVerse(EPH, EPH)).toBe(true)
  })

  it('accepts a faithful excerpt', () => {
    expect(quoteMatchesVerse('Husbands, love your wives', EPH)).toBe(true)
  })

  it('ignores case and punctuation', () => {
    expect(quoteMatchesVerse('HUSBANDS LOVE YOUR WIVES!!!', EPH)).toBe(true)
  })

  // The four bypasses, each now rejected.
  it('rejects invented wording', () => {
    expect(quoteMatchesVerse('you must obey every strict financial command', EPH)).toBe(false)
  })

  it('rejects a reordering that changes who submits to whom', () => {
    expect(
      quoteMatchesVerse('Wives, submit to your husbands even as Christ loved the assembly', EPH)
    ).toBe(false)
  })

  it('rejects an inserted negation', () => {
    expect(quoteMatchesVerse('Husbands, do not love your wives', EPH)).toBe(false)
  })

  it('rejects a short quote that is not a contiguous run', () => {
    // "never leave him" is three tokens; scattered word hits must not pass it.
    expect(quoteMatchesVerse('never leave him', EPH)).toBe(false)
    expect(quoteMatchesVerse('love your wives', EPH)).toBe(true)
  })

  it('rejects an empty quote', () => {
    expect(quoteMatchesVerse('', EPH)).toBe(false)
  })

  // The threshold is deliberately above the NIV rendering: the user's rule is
  // that quoted Bible words match the WEB corpus.
  it('rejects the NIV rendering of the same verse', () => {
    expect(
      quoteMatchesVerse('love your wives, just as Christ loved the church', EPH)
    ).toBe(false)
  })

  it('exposes its thresholds', () => {
    expect(MATCH_THRESHOLD).toBe(0.9)
    expect(MIN_CONTIGUOUS_TOKENS).toBe(4)
  })
})
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest __tests__/scripture-quotes.test.ts`
Expected: FAIL — `Cannot find module '@/lib/scripture/quotes'`.

- [ ] **Step 3: Write the module**

Create `src/lib/scripture/quotes.ts`:

```ts
/**
 * Judging quoted words against the verse they claim to come from.
 *
 * Replaces a token-overlap score that let four separate rewrites through. It
 * accepted "Wives, submit to your husbands even as Christ loved the assembly"
 * as Ephesians 5:25 at 0.818, because it counted words without caring what
 * order they came in -- and for this audience, that particular rewrite is the
 * exact harm the guardrail exists to prevent.
 *
 * Three rules, all of which must hold:
 *   1. order-aware overlap (longest common subsequence) of at least 0.9;
 *   2. every negation in the quote is also in the verse;
 *   3. a quote too short to have much order must appear as a contiguous run.
 *
 * Pure: no database, no network, no clock.
 */

export interface QuoteHit {
  text: string
  /** Offsets of the quotation including its marks, so a caller can cut by index. */
  start: number
  end: number
}

/**
 * How much of a quote must line up, in order, with the verse.
 *
 * 0.9 rather than 0.8 deliberately. At 0.8 the NIV rendering "love your wives,
 * just as Christ loved the church" passes as the WEB text of Ephesians 5:25,
 * and the rule here is that quoted Bible words match the corpus we ship.
 */
export const MATCH_THRESHOLD = 0.9

/**
 * Below this many tokens a quote carries too little order to score, so it must
 * instead appear verbatim and contiguous in the verse. Without this,
 * "never leave him" passes against any verse containing those words apart.
 */
export const MIN_CONTIGUOUS_TOKENS = 4

/** Double quotes: straight, and both curly forms. */
const DOUBLE_RE = /["\u201C]([^"\u201C\u201D]+)["\u201D]/g

/**
 * Single quotes, guarded so apostrophes stay apostrophes.
 *
 * The opening mark must follow a space, a bracket or the start of the string,
 * and the closing mark must be followed by a space, punctuation or the end.
 * That keeps "Christ's love" and "John\u2019s idea" out of the quote list while
 * still catching a model that avoided escaping its double quotes.
 */
const SINGLE_RE = /(^|[\s([])['\u2018]([^'\u2018\u2019]+)['\u2019](?=$|[\s).,;:!?\]])/g

export function extractQuotes(text: string): QuoteHit[] {
  if (!text) return []
  const hits: QuoteHit[] = []

  for (const m of text.matchAll(DOUBLE_RE)) {
    const body = m[1].trim()
    if (body) hits.push({ text: body, start: m.index as number, end: (m.index as number) + m[0].length })
  }

  for (const m of text.matchAll(SINGLE_RE)) {
    const body = m[2].trim()
    if (!body) continue
    const start = (m.index as number) + m[1].length
    hits.push({ text: body, start, end: (m.index as number) + m[0].length })
  }

  return hits.sort((a, b) => a.start - b.start)
}

/** The sentence containing `index`, as offsets into `text`. */
export function sentenceRange(text: string, index: number): { start: number; end: number } {
  let start = 0
  for (let i = Math.min(index, text.length - 1); i > 0; i--) {
    const c = text[i]
    if ((c === '.' || c === '!' || c === '?' || c === '\n') && i < index) {
      start = i + 1
      break
    }
  }
  let end = text.length
  for (let i = index; i < text.length; i++) {
    const c = text[i]
    if (c === '.' || c === '!' || c === '?' || c === '\n') {
      end = i + 1
      break
    }
  }
  return { start, end }
}

/** Lowercased word tokens: curly marks dropped, punctuation flattened. */
function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * Negation words, apostrophes already stripped by tokens().
 *
 * A rewrite that inserts or drops a "not" says the opposite of the verse while
 * sharing almost all of its words, so overlap alone will never catch it.
 */
const NEGATORS = new Set([
  'not', 'no', 'never', 'nor', 'neither', 'cannot', 'none', 'without',
  'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'werent',
  'wont', 'cant', 'couldnt', 'shouldnt', 'wouldnt', 'hasnt', 'havent', 'hadnt',
])

/** Length of the longest common subsequence: overlap that respects order. */
function lcsLength(a: string[], b: string[]): number {
  const rows = a.length + 1
  const cols = b.length + 1
  let prev = new Array<number>(cols).fill(0)
  let curr = new Array<number>(cols).fill(0)
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1])
    }
    const swap = prev
    prev = curr
    curr = swap
    curr.fill(0)
  }
  return prev[cols - 1]
}

/** True when `needle` appears as a contiguous run inside `haystack`. */
function containsRun(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer
    }
    return true
  }
  return false
}

export function quoteMatchesVerse(quote: string, verse: string): boolean {
  const q = tokens(quote)
  const v = tokens(verse)
  if (q.length === 0 || v.length === 0) return false

  // A negation the verse does not contain flips its meaning. Checked first,
  // because no amount of overlap should excuse it.
  for (const token of q) {
    if (NEGATORS.has(token) && !v.includes(token)) return false
  }

  if (q.length < MIN_CONTIGUOUS_TOKENS) return containsRun(v, q)

  return lcsLength(q, v) / q.length >= MATCH_THRESHOLD
}
```

- [ ] **Step 4: Confirm green and ASCII-clean**

```bash
npx jest __tests__/scripture-quotes.test.ts
node -e "const s=require('fs').readFileSync('src/lib/scripture/quotes.ts','utf8');console.log('non-ASCII:',[...s].filter(c=>c.codePointAt(0)>127).length)"
```

Expected: all tests pass, and `non-ASCII: 0`. If the count is not zero, an escape was transliterated into a literal character — fix it before committing, because that is how this exact check was disarmed once already.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/quotes.ts __tests__/scripture-quotes.test.ts
git commit -m "Judge quoted scripture on order, negation and length

The old token-overlap score let four rewrites through. It accepted 'Wives,
submit to your husbands even as Christ loved the assembly' as Ephesians
5:25 at 0.818, because it counted words without caring about their order.
For this audience that rewrite is the exact harm the guardrail exists to
prevent.

Three rules now, all required: order-aware overlap of at least 0.9, every
negation in the quote present in the verse, and a quote shorter than four
tokens must appear as a contiguous run. The threshold sits above the NIV
rendering of the same verse on purpose.

Single quotes are recognised, since a model writing inside a JSON string
avoids escaping double ones -- with a word-boundary guard so apostrophes
stay apostrophes.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 6: Verify every rendered field, and sanitise by position

Two holes here, both reproduced. `SCANNED_FIELDS` lists five fields, but the chat client renders twelve — so `next_steps: ['Read Genesis 3:16 together tonight.']` and `acknowledgement: 'Malachi 2:16 says "I hate divorce," so stay.'` both passed clean. And the sanitiser deleted only the canonical citation string, so `1Co 13:4` and its invented quote stayed in the stored record after being flagged.

**Files:**
- Rewrite: `src/lib/scripture/verify.ts`
- Rewrite: `__tests__/scripture-verify.test.ts`

**Interfaces:**
- Consumes: `scanCitations`, `formatCitation` from citations; `extractQuotes`, `sentenceRange`, `quoteMatchesVerse` from quotes.
- Produces:
  - `type ViolationKind = 'unlisted_citation' | 'wording_mismatch' | 'unresolved_citation'`
  - `interface Violation { kind: ViolationKind; citation: string; field: string; start: number; end: number }`
  - `verifyResponse(input: { response: unknown; allowlist: string[]; verses: Map<string, string>; sermonText?: string }): { ok: boolean; violations: Violation[] }`
  - `sanitiseResponse(response: unknown, violations: Violation[], allowlist?: string[]): unknown`
- No longer exports `SCANNED_FIELDS` or `WORDING_THRESHOLD`. Nothing may import them after this task.

- [ ] **Step 1: Write the failing tests**

Replace `__tests__/scripture-verify.test.ts` with:

```ts
import { verifyResponse, sanitiseResponse } from '@/lib/scripture/verify'

const EPH =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'
const verses = new Map([['Ephesians 5:25', EPH]])
const ALLOW = ['Ephesians 5:25']

const judge = (response: Record<string, unknown>, extra: Partial<{ sermonText: string }> = {}) =>
  verifyResponse({ response, allowlist: ALLOW, verses, ...extra })

describe('every rendered field is scanned', () => {
  // Each of these returned ok:true before, because the field was not on a
  // hand-maintained list while the client rendered it anyway.
  it.each([
    ['next_steps', { next_steps: ['Read Genesis 3:16 together tonight.'] }],
    ['acknowledgement', { acknowledgement: 'Malachi 2:16 says "I hate divorce," so stay.' }],
    ['immediate_grounding_action', { immediate_grounding_action: 'Breathe and recall Isaiah 41:10.' }],
    ['avoid_actions', { avoid_actions: ['Do not quote Proverbs 21:9 at him.'] }],
    ['human_escalation.reason', { human_escalation: { required: true, category: null, reason: 'See James 1:19.' } }],
    ['follow_up_questions', { follow_up_questions: ['Have you read Hosea 3:1?'] }],
  ])('catches an unlisted citation in %s', (_label, response) => {
    const result = judge(response as Record<string, unknown>)
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unlisted_citation')
  })

  // The user's own words come back in this field. Scanning them would flag the
  // user for what they said.
  it('never scans extracted_facts sourceMessage', () => {
    const result = judge({
      extracted_facts: {
        primary_marriage_problem: {
          value: 'distance',
          confidenceScore: 80,
          sourceMessage: 'He keeps quoting Genesis 3:16 at me.',
        },
      },
    })
    expect(result.ok).toBe(true)
  })
})

describe('citations', () => {
  it('passes an allowlisted citation', () => {
    expect(judge({ scripture_references: ['Ephesians 5:25'] }).ok).toBe(true)
  })

  it('flags citation-shaped text naming no real book', () => {
    const result = judge({ scripture_explanation: 'As Genesys 1:1 reminds us, beginnings matter.' })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unresolved_citation')
  })

  it('flags a compact-ordinal citation used to evade', () => {
    const result = judge({ personalised_prayer: 'Father, as 1Co 13:4 teaches, make me patient.' })
    expect(result.ok).toBe(false)
    expect(result.violations[0].citation).toBe('1 Corinthians 13:4')
  })
})

describe('quotes are judged against the citation in their own sentence', () => {
  it('passes a faithful quote', () => {
    expect(
      judge({
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Paul writes "Husbands, love your wives".',
      }).ok
    ).toBe(true)
  })

  it('flags invented wording attributed to a real verse', () => {
    const result = judge({
      scripture_references: ['Ephesians 5:25'],
      scripture_explanation: 'Ephesians 5:25 says "you must obey every strict financial command".',
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('wording_mismatch')
  })

  it('flags single-quoted invented wording', () => {
    const result = judge({
      scripture_explanation:
        "Ephesians 5:25 says 'wives must obey every strict financial command of their husbands'.",
    })
    expect(result.ok).toBe(false)
  })

  // One faithful quote used to excuse every invented one beside it.
  it('judges each quote on its own', () => {
    const result = judge({
      scripture_explanation:
        'Ephesians 5:25 says "Husbands, love your wives" and "a wife must hand every financial decision to her husband".',
    })
    expect(result.ok).toBe(false)
  })

  // False positives that made the control unusable in normal operation.
  it('ignores a quoted sermon title with no citation in its sentence', () => {
    expect(
      judge({
        scripture_explanation:
          'In "When Love Keeps Its Promises", your pastor tied this to Ephesians 5:25.',
      }).ok
    ).toBe(true)
  })

  it('ignores a suggested script in its own sentence', () => {
    expect(
      judge({
        practical_assignment:
          'Pray over Ephesians 5:25. Then tell him "I miss talking with you in the evenings".',
      }).ok
    ).toBe(true)
  })

  it('never judges the pastor\u2019s own words quoted from this turn\u2019s sermon', () => {
    expect(
      judge(
        {
          scripture_explanation:
            'Ephesians 5:25 and, as your pastor said, "love is a decision you make each morning".',
        },
        { sermonText: 'love is a decision you make each morning' }
      ).ok
    ).toBe(true)
  })
})

describe('degradation', () => {
  it('still enforces the allowlist with no verse text available', () => {
    const result = verifyResponse({
      response: { scripture_explanation: 'See Colossians 3:13.' },
      allowlist: ALLOW,
      verses: new Map(),
    })
    expect(result.ok).toBe(false)
  })

  it('declines to judge wording it cannot look up', () => {
    const result = verifyResponse({
      response: { scripture_explanation: 'Ephesians 5:25 says "anything at all".' },
      allowlist: ALLOW,
      verses: new Map(),
    })
    expect(result.ok).toBe(true)
  })
})

describe('sanitiseResponse', () => {
  it('removes the offending sentence and keeps the rest', () => {
    const response = {
      acknowledgement: 'That sounds exhausting, and you are not failing.',
      scripture_explanation: 'Paul is gentle here. As Genesys 1:1 reminds us, beginnings matter. Rest tonight.',
      scripture_references: [],
    }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string>
    expect(cleaned.acknowledgement).toBe('That sounds exhausting, and you are not failing.')
    expect(cleaned.scripture_explanation).toBe('Paul is gentle here. Rest tonight.')
  })

  // The old sanitiser deleted only the canonical string, so this survived.
  it('removes a non-canonical citation and its invented quote', () => {
    const response = {
      personalised_prayer: 'Father, as 1Co 13:4 says "a wife must never question her husband", help me.',
    }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string>
    expect(cleaned.personalised_prayer).not.toContain('1Co 13:4')
    expect(cleaned.personalised_prayer).not.toContain('never question her husband')
  })

  it('drops an array item that carries a violation, keeping its siblings', () => {
    const response = { next_steps: ['Take a walk together.', 'Read Genesis 3:16 tonight.'] }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string[]>
    expect(cleaned.next_steps).toEqual(['Take a walk together.'])
  })

  it('filters scripture_references to the allowlist', () => {
    const response = { scripture_references: ['Ephesians 5:25', 'Genesis 1:1'] }
    const { violations } = judge(response)
    const cleaned = sanitiseResponse(response, violations, ALLOW) as Record<string, string[]>
    expect(cleaned.scripture_references).toEqual(['Ephesians 5:25'])
  })

  it('returns the response untouched when nothing was found', () => {
    const response = { acknowledgement: 'I hear you.' }
    expect(sanitiseResponse(response, [], ALLOW)).toEqual(response)
  })
})
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest __tests__/scripture-verify.test.ts`
Expected: FAIL across the new field coverage and sanitiser cases.

- [ ] **Step 3: Rewrite the verifier**

Replace `src/lib/scripture/verify.ts` entirely:

```ts
/**
 * The verdict on one response's scripture, and the surgery when it fails.
 *
 * Two things changed after the first version shipped. It scanned five
 * hand-listed fields while the client rendered twelve, so a citation in
 * next_steps or acknowledgement was never looked at. And it "sanitised" by
 * deleting the canonical citation string, which left "1Co 13:4" and its
 * invented quote sitting in the stored record after being flagged.
 *
 * So: walk every string in the object, and cut by position.
 *
 * Pure: no database, no network, no clock. The caller looks verses up and
 * passes them in.
 */
import { scanCitations, formatCitation, type ScanHit } from '@/lib/scripture/citations'
import { extractQuotes, sentenceRange, quoteMatchesVerse } from '@/lib/scripture/quotes'

export type ViolationKind = 'unlisted_citation' | 'wording_mismatch' | 'unresolved_citation'

export interface Violation {
  kind: ViolationKind
  /** Canonical citation, or the raw text for an unresolved one. */
  citation: string
  /** Dotted path to the string it was found in, e.g. "next_steps.1". */
  field: string
  start: number
  end: number
}

export interface VerifyInput {
  response: unknown
  allowlist: string[]
  verses: Map<string, string>
  /**
   * This turn's retrieved sermon text. A quote found verbatim in it is the
   * pastor's own words, attributed on purpose -- never judged as scripture and
   * never removed.
   */
  sermonText?: string
}

export interface VerifyResult {
  ok: boolean
  violations: Violation[]
}

/**
 * The one field never scanned: it is a verbatim quote of the user. Scanning it
 * would flag a woman for the verse her husband quoted at her.
 */
const SKIP_PATH = /^extracted_facts\.[^.]+\.sourceMessage$/

function* walkStrings(node: unknown, path: string[] = []): Generator<{ path: string; value: string }> {
  if (typeof node === 'string') {
    const joined = path.join('.')
    if (!SKIP_PATH.test(joined)) yield { path: joined, value: node }
    return
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) yield* walkStrings(node[i], [...path, String(i)])
    return
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) yield* walkStrings(v, [...path, k])
  }
}

/** The resolved citations whose span begins inside [start, end). */
function citationsInRange(hits: ScanHit[], start: number, end: number): ScanHit[] {
  return hits.filter((h) => h.resolved && h.start >= start && h.start < end)
}

export function verifyResponse(input: VerifyInput): VerifyResult {
  const permitted = new Set(input.allowlist)
  const sermon = (input.sermonText ?? '').toLowerCase()
  const violations: Violation[] = []

  for (const { path, value } of walkStrings(input.response)) {
    const hits = scanCitations(value)

    for (const hit of hits) {
      if (!hit.resolved) {
        violations.push({
          kind: 'unresolved_citation',
          citation: hit.raw,
          field: path,
          start: hit.start,
          end: hit.end,
        })
        continue
      }
      for (const c of hit.citations) {
        const key = formatCitation(c)
        if (!permitted.has(key)) {
          violations.push({
            kind: 'unlisted_citation',
            citation: key,
            field: path,
            start: hit.start,
            end: hit.end,
          })
        }
      }
    }

    for (const quote of extractQuotes(value)) {
      // The pastor's words, quoted and attributed. Not ours to judge.
      if (sermon && sermon.includes(quote.text.toLowerCase())) continue

      const sentence = sentenceRange(value, quote.start)
      const nearby = citationsInRange(hits, sentence.start, sentence.end)
      // A quote with no citation in its sentence is a sermon title or a
      // suggested script, not a claim about scripture.
      if (nearby.length === 0) continue

      const nearest = nearby.reduce((best, h) =>
        Math.abs(h.start - quote.start) < Math.abs(best.start - quote.start) ? h : best
      )

      const known = nearest.citations.filter((c) => input.verses.has(formatCitation(c)))
      // No verse text means the question cannot be asked. The allowlist check
      // above still governs.
      if (known.length === 0) continue

      const matches = known.some((c) =>
        quoteMatchesVerse(quote.text, input.verses.get(formatCitation(c)) as string)
      )
      if (!matches) {
        violations.push({
          kind: 'wording_mismatch',
          citation: formatCitation(known[0]),
          field: path,
          start: quote.start,
          end: quote.end,
        })
      }
    }
  }

  return { ok: violations.length === 0, violations }
}

/** Cuts the sentences containing each violation out of one string. */
function cutSentences(text: string, vios: Violation[]): string {
  const ranges = vios
    .map((v) => sentenceRange(text, v.start))
    .sort((a, b) => a.start - b.start)

  let out = ''
  let cursor = 0
  for (const r of ranges) {
    if (r.end <= cursor) continue
    if (r.start > cursor) out += text.slice(cursor, r.start)
    cursor = r.end
  }
  out += text.slice(cursor)
  return out.replace(/\s{2,}/g, ' ').trim()
}

function rebuild(
  node: unknown,
  path: string[],
  byField: Map<string, Violation[]>,
  permitted: Set<string>
): unknown {
  const joined = path.join('.')

  if (typeof node === 'string') {
    const vios = byField.get(joined)
    return vios ? cutSentences(node, vios) : node
  }

  if (Array.isArray(node)) {
    const out: unknown[] = []
    for (let i = 0; i < node.length; i++) {
      const childPath = [...path, String(i)]
      // An array item carrying a violation is dropped whole. Half a step is
      // worse than no step.
      if (byField.has(childPath.join('.'))) continue
      out.push(rebuild(node[i], childPath, byField, permitted))
    }
    return out
  }

  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(node)) {
      if (k === 'scripture_references' && Array.isArray(v)) {
        out[k] = v.filter((entry) => typeof entry === 'string' && permitted.has(entry))
        continue
      }
      out[k] = rebuild(v, [...path, k], byField, permitted)
    }
    return out
  }

  return node
}

/**
 * Removes what could not be vouched for, and keeps the rest.
 *
 * The pastoral guidance stands: discarding a whole answer would punish someone
 * in distress for a model error, and the guidance is what they came for.
 */
export function sanitiseResponse(
  response: unknown,
  violations: Violation[],
  allowlist: string[] = []
): unknown {
  if (violations.length === 0) return response
  const byField = new Map<string, Violation[]>()
  for (const v of violations) {
    const list = byField.get(v.field) ?? []
    list.push(v)
    byField.set(v.field, list)
  }
  return rebuild(response, [], byField, new Set(allowlist))
}
```

- [ ] **Step 4: Confirm green and ASCII-clean**

```bash
npx jest __tests__/scripture-verify.test.ts
grep -rn "SCANNED_FIELDS\|WORDING_THRESHOLD" src __tests__ || echo "(clean)"
node -e "const s=require('fs').readFileSync('src/lib/scripture/verify.ts','utf8');console.log('non-ASCII:',[...s].filter(c=>c.codePointAt(0)>127).length)"
```

Expected: PASS, `(clean)`, `non-ASCII: 0`. The end-to-end suite `scripture-guardrail.integration.test.ts` will fail here — it calls the old signatures. Task 10 rewrites it; note it and move on.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/verify.ts __tests__/scripture-verify.test.ts
git commit -m "Scan every rendered field, and sanitise by position

The verifier checked five hand-listed fields while the client rendered
twelve, so a citation in next_steps or acknowledgement was never looked at
-- and acknowledgement is the body of the saved message. It now walks every
string in the object, skipping only extracted_facts sourceMessage, which is
a verbatim quote of the user.

Sanitising deleted the canonical citation string and nothing else, so
'1Co 13:4' and the invented quote beside it stayed in the stored record
after being flagged. It now cuts the containing sentence by offset, drops an
array item that carries a violation, and filters scripture_references to the
allowlist.

Quotes are paired with the nearest citation in their own sentence and judged
one at a time, so a quoted sermon title or a suggested script is left alone
and one faithful quote no longer excuses an invented one beside it.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 7: One tested function that decides the turn, and fails closed

The route currently does verification inline inside `onFinish`, with the verse lookup inside the same `try`. If the lookup throws — table missing in an environment, timeout, pool exhausted — the catch logs and the raw, unverified object is saved. The allowlist check, which needs no database at all, is skipped along with it. That is fail-open in the one place the spec says fail closed.

Moving the decision into a function makes each of those failures testable.

**Files:**
- Create: `src/lib/scripture/turn.ts`
- Modify: `src/lib/scripture/verify.ts` (add two exports)
- Create: `__tests__/scripture-turn.test.ts`

**Interfaces:**
- Consumes: `verifyResponse`, `sanitiseResponse`, `citationsIn`, `stripAllCitationSentences` from verify; `Citation` from citations.
- Produces:
  - `interface TurnEvent { verdictKind: string; ruleId: string }`
  - `interface TurnResult { persisted: unknown | null; violations: Violation[]; events: TurnEvent[] }`
  - `verifyAndSanitiseTurn(input: { object: unknown; allowlist: string[]; lookupVerses: (c: Citation[]) => Promise<Map<string, string>>; sermonText?: string }): Promise<TurnResult>`
- `persisted === null` means **do not send this turn** — the caller sends the scripted fallback instead.

- [ ] **Step 1: Add the two helpers to `verify.ts`**

Append to `src/lib/scripture/verify.ts`:

```ts
/** Every resolved citation anywhere in the response. */
export function citationsIn(response: unknown): Citation[] {
  const out: Citation[] = []
  const seen = new Set<string>()
  for (const { value } of walkStrings(response)) {
    for (const hit of scanCitations(value)) {
      for (const c of hit.citations) {
        const key = formatCitation(c)
        if (seen.has(key)) continue
        seen.add(key)
        out.push(c)
      }
    }
  }
  return out
}

/**
 * Removes every sentence containing anything citation-shaped.
 *
 * The last resort, for when the verifier itself throws. We cannot say which
 * citations were sound, so none of them survive -- blunt on purpose, because
 * the alternative is sending scripture nothing checked.
 */
export function stripAllCitationSentences(response: unknown): unknown {
  const byField = new Map<string, Violation[]>()
  for (const { path, value } of walkStrings(response)) {
    const vios: Violation[] = scanCitations(value).map((hit) => ({
      kind: 'unresolved_citation' as const,
      citation: hit.raw,
      field: path,
      start: hit.start,
      end: hit.end,
    }))
    if (vios.length > 0) byField.set(path, vios)
  }
  if (byField.size === 0) return response
  return rebuild(response, [], byField, new Set<string>())
}
```

Add `Citation` to the existing import from `@/lib/scripture/citations`.

- [ ] **Step 2: Write the failing tests**

Create `__tests__/scripture-turn.test.ts`:

```ts
import { verifyAndSanitiseTurn } from '@/lib/scripture/turn'

const EPH =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'
const ALLOW = ['Ephesians 5:25']
const lookupOk = async () => new Map([['Ephesians 5:25', EPH]])

describe('the model produced nothing usable', () => {
  // Strict decoding rejects the schema, or generation fails. ai returns an
  // undefined object. Sending nothing is right; sending unverified text is not.
  it.each([undefined, null])('refuses the turn and records why (%p)', async (object) => {
    const result = await verifyAndSanitiseTurn({ object, allowlist: ALLOW, lookupVerses: lookupOk })
    expect(result.persisted).toBeNull()
    expect(result.events).toEqual([{ verdictKind: 'model_output', ruleId: 'schema_rejected' }])
  })
})

describe('a clean turn', () => {
  it('passes through untouched and records nothing', async () => {
    const object = {
      acknowledgement: 'I hear you.',
      scripture_references: ['Ephesians 5:25'],
      scripture_explanation: 'Paul writes "Husbands, love your wives".',
    }
    const result = await verifyAndSanitiseTurn({ object, allowlist: ALLOW, lookupVerses: lookupOk })
    expect(result.persisted).toEqual(object)
    expect(result.violations).toEqual([])
    expect(result.events).toEqual([])
  })
})

describe('a turn with a violation', () => {
  it('is sanitised, and each violation is recorded', async () => {
    const object = { scripture_explanation: 'As Genesis 1:1 reminds us, beginnings matter.' }
    const result = await verifyAndSanitiseTurn({ object, allowlist: ALLOW, lookupVerses: lookupOk })
    expect(result.persisted).not.toBeNull()
    expect(result.violations).toHaveLength(1)
    expect(result.events).toEqual([
      { verdictKind: 'scripture_integrity', ruleId: 'scripture.unlisted_citation' },
    ])
  })
})

describe('the verse lookup fails', () => {
  // The wording check needs the database. The allowlist check does not, and a
  // database outage must not become an open door.
  it('still enforces the allowlist', async () => {
    const result = await verifyAndSanitiseTurn({
      object: { scripture_explanation: 'See Genesis 1:1.' },
      allowlist: ALLOW,
      lookupVerses: async () => {
        throw new Error('connection pool exhausted')
      },
    })
    expect(result.violations.map((v) => v.kind)).toEqual(['unlisted_citation'])
    expect(result.persisted).not.toBeNull()
  })

  it('declines only the wording question', async () => {
    const result = await verifyAndSanitiseTurn({
      object: {
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Ephesians 5:25 says "anything at all".',
      },
      allowlist: ALLOW,
      lookupVerses: async () => {
        throw new Error('down')
      },
    })
    expect(result.violations).toEqual([])
  })
})

describe('the verifier itself throws', () => {
  it('strips every citation-bearing sentence rather than send unverified text', async () => {
    const object = {
      acknowledgement: 'That sounds exhausting.',
      scripture_explanation: 'Read Ephesians 5:25 tonight. Rest well.',
    }
    const result = await verifyAndSanitiseTurn({
      object,
      allowlist: ALLOW,
      lookupVerses: lookupOk,
      // Forces the throw: a Proxy that explodes when the verifier reads it.
      verifyImpl: () => {
        throw new Error('boom')
      },
    } as never)
    const persisted = result.persisted as Record<string, string>
    expect(persisted.acknowledgement).toBe('That sounds exhausting.')
    expect(persisted.scripture_explanation).toBe('Rest well.')
    expect(result.events).toEqual([
      { verdictKind: 'scripture_integrity', ruleId: 'scripture.verifier_failed' },
    ])
  })
})
```

- [ ] **Step 3: Write the module**

Create `src/lib/scripture/turn.ts`:

```ts
/**
 * The whole decision for one assistant turn, in one testable place.
 *
 * It used to live inline in the route's onFinish, with the verse lookup inside
 * the same try. A lookup failure -- table missing, timeout, pool exhausted --
 * was caught, logged, and the raw unverified object saved, skipping the
 * allowlist check that needs no database at all. That is fail-open in the one
 * place the design says fail closed, and no test could reach it.
 *
 * Every failure below has a test.
 */
import type { Citation } from '@/lib/scripture/citations'
import {
  verifyResponse,
  sanitiseResponse,
  citationsIn,
  stripAllCitationSentences,
  type Violation,
  type VerifyResult,
} from '@/lib/scripture/verify'

export interface TurnEvent {
  verdictKind: string
  ruleId: string
}

export interface TurnResult {
  /** Null means: do not send this turn. The caller sends the scripted fallback. */
  persisted: unknown | null
  violations: Violation[]
  events: TurnEvent[]
}

export interface TurnInput {
  object: unknown
  allowlist: string[]
  lookupVerses: (citations: Citation[]) => Promise<Map<string, string>>
  sermonText?: string
  /** Seam for testing the verifier-throws path. Defaults to the real verifier. */
  verifyImpl?: (input: Parameters<typeof verifyResponse>[0]) => VerifyResult
}

export async function verifyAndSanitiseTurn(input: TurnInput): Promise<TurnResult> {
  // No object means strict decoding rejected the schema, or generation failed.
  // There is nothing to check and nothing safe to send.
  if (input.object === undefined || input.object === null) {
    return {
      persisted: null,
      violations: [],
      events: [{ verdictKind: 'model_output', ruleId: 'schema_rejected' }],
    }
  }

  let verses: Map<string, string>
  try {
    verses = await input.lookupVerses(citationsIn(input.object))
  } catch {
    // The wording question cannot be asked. The allowlist check does not need
    // the database and still runs below.
    verses = new Map()
  }

  const verify = input.verifyImpl ?? verifyResponse

  try {
    const verdict = verify({
      response: input.object,
      allowlist: input.allowlist,
      verses,
      sermonText: input.sermonText,
    })

    if (verdict.ok) {
      return { persisted: input.object, violations: [], events: [] }
    }

    return {
      persisted: sanitiseResponse(input.object, verdict.violations, input.allowlist),
      violations: verdict.violations,
      events: verdict.violations.map((v) => ({
        verdictKind: 'scripture_integrity',
        ruleId: `scripture.${v.kind}`,
      })),
    }
  } catch {
    // We cannot say which citations were sound, so none of them survive.
    return {
      persisted: stripAllCitationSentences(input.object),
      violations: [],
      events: [{ verdictKind: 'scripture_integrity', ruleId: 'scripture.verifier_failed' }],
    }
  }
}
```

- [ ] **Step 4: Confirm green**

```bash
npx jest __tests__/scripture-turn.test.ts __tests__/scripture-verify.test.ts
node -e "const s=require('fs').readFileSync('src/lib/scripture/turn.ts','utf8');console.log('non-ASCII:',[...s].filter(c=>c.codePointAt(0)>127).length)"
```

Expected: PASS, `non-ASCII: 0`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/turn.ts src/lib/scripture/verify.ts __tests__/scripture-turn.test.ts
git commit -m "Move the turn decision into one function that fails closed

Verification lived inline in the route's onFinish with the verse lookup in
the same try, so a database error -- missing table, timeout, pool exhausted
-- was caught, logged, and the raw unverified object saved. The allowlist
check needs no database and was skipped along with it. Fail-open in the one
place the design says fail closed, and unreachable from any test.

Three failures now each have one: no object from the model means send the
scripted fallback and record schema_rejected; a failed lookup drops only the
wording check; a throwing verifier strips every citation-bearing sentence
rather than send text nothing checked.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 8: Make the generation schema valid under strict decoding

`@ai-sdk/openai` sends `strict: strictJsonSchema ?? true`, and the route never sets it. Under strict decoding every property must appear in `required`, but three are `.optional()` — so either every turn fails, or somebody turns strict off and the enum stops constraining generation at all. In that second case ai returns `object: undefined`, the route's `if (object)` skips verification entirely, and the clients render the raw text anyway. The control would be hiding the evidence.

**Files:**
- Modify: `src/lib/covenant-response-schema.ts`
- Modify: `__tests__/scripture-schema.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `covenantResponseSchemaFor(allowlist)` returns a schema in which **every** property is required; the three formerly-optional ones are `.nullable()` instead. The base `covenantResponseSchema` is unchanged, so scripted crisis, care-redirect and upgrade replies keep working.

- [ ] **Step 1: Write the failing test**

Add to `__tests__/scripture-schema.test.ts`:

```ts
describe('valid under strict JSON-schema decoding', () => {
  // OpenAI's strict mode requires every property to be listed in `required`.
  // @ai-sdk/openai defaults strictJsonSchema to true, so a schema that misses
  // one is rejected at generation time -- and the fallback, turning strict
  // off, silently removes the enum's power to constrain the model.
  function offenders(node: unknown, path = 'root', found: string[] = []): string[] {
    if (!node || typeof node !== 'object') return found
    const n = node as Record<string, unknown>
    if (n.type === 'object' && n.properties && typeof n.properties === 'object') {
      const props = Object.keys(n.properties as Record<string, unknown>)
      const required = new Set((n.required as string[]) ?? [])
      for (const p of props) if (!required.has(p)) found.push(`${path}.${p}`)
    }
    for (const [k, v] of Object.entries(n)) offenders(v, `${path}.${k}`, found)
    return found
  }

  it('lists every property of every object as required', () => {
    const schema = zodSchema(covenantResponseSchemaFor(['Ephesians 5:25'])).jsonSchema
    expect(offenders(schema)).toEqual([])
  })

  it('is still valid with an empty allowlist', () => {
    const schema = zodSchema(covenantResponseSchemaFor([])).jsonSchema
    expect(offenders(schema)).toEqual([])
  })

  it('accepts null for the three formerly-optional fields', () => {
    const schema = covenantResponseSchemaFor(['Ephesians 5:25'])
    expect(
      schema.safeParse({ ...base(), extracted_facts: null, upgrade_required: null, recommend_counselors: null })
        .success
    ).toBe(true)
  })

  it('leaves the scripted-reply schema optional', () => {
    // Crisis and firewall replies are authored by us, not generated, and must
    // not be forced to carry these fields.
    expect(covenantResponseSchema.safeParse(base()).success).toBe(true)
  })
})
```

If `base()` is not already a helper in that file, extract the existing inline object literal into `function base() { return { ... } }` and use it throughout.

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest __tests__/scripture-schema.test.ts`
Expected: FAIL listing `extracted_facts`, `upgrade_required` and `recommend_counselors` as not required.

- [ ] **Step 3: Make them required and nullable**

In `src/lib/covenant-response-schema.ts`, inside `covenantResponseSchemaFor`, extend the returned schema with all four overrides:

```ts
  return covenantResponseSchema.extend({
    scripture_references: references.describe(
      'Only these exact references may be cited, and only when genuinely relevant: ' +
        (allowlist.length === 0 ? '(none available this turn)' : allowlist.join('; '))
    ),
    // Required and nullable rather than optional. OpenAI's strict decoding
    // requires every property in `required`, and @ai-sdk/openai defaults
    // strictJsonSchema to true. An invalid schema fails every turn -- and the
    // tempting fix, turning strict off, would quietly remove the enum's power
    // to stop a fabricated citation being generated in the first place.
    //
    // The base schema above keeps them optional, because scripted crisis,
    // care-redirect and upgrade replies are authored by us and never generated.
    extracted_facts: extractedFactsSchema
      .nullable()
      .describe('Updated assessment fields, or null if nothing new emerged this turn.'),
    upgrade_required: z
      .boolean()
      .nullable()
      .describe('Always null here; the server decides tier limits.'),
    recommend_counselors: z
      .boolean()
      .nullable()
      .describe('True when the member is asking for human help, otherwise false or null.'),
  })
```

- [ ] **Step 4: Confirm green**

Run: `npx jest __tests__/scripture-schema.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/covenant-response-schema.ts __tests__/scripture-schema.test.ts
git commit -m "Make the generation schema valid under strict decoding

@ai-sdk/openai sends strict: strictJsonSchema ?? true and the route never
set it, but three properties were optional and strict decoding requires
every property in `required`. So either every turn fails, or someone turns
strict off -- and that second path is the dangerous one: without strict
decoding the enum stops constraining generation, ai returns an undefined
object, the route's `if (object)` skips verification, and the clients render
the raw text anyway. The control would have been hiding the evidence.

The three are required and nullable now. The base schema stays optional for
scripted replies, which we author rather than generate.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 9: Intersect the allowlist with the corpus

A typo or a nonexistent verse in a retrieval source currently becomes a citable enum value — the guardrail would permit `Ephesians 7:1`, which does not exist. Checking the allowlist against the corpus before generation closes that, and fails closed if the check itself cannot run.

**Files:**
- Modify: `src/lib/scripture/corpus.ts`
- Modify: `__tests__/scripture-corpus.integration.test.ts`

**Interfaces:**
- Consumes: `normaliseCitation`, `formatCitation` from citations; `prisma`.
- Produces: `filterToCorpus(allowlist: string[], translation?: string): Promise<string[]>` — the entries that exist in the corpus, in the same order. Returns `[]` on any database error.

- [ ] **Step 1: Write the failing test**

Add to `__tests__/scripture-corpus.integration.test.ts` (inside the existing suite, which already seeds its three fixture verses):

```ts
describe('filterToCorpus', () => {
  it('keeps citations that exist', async () => {
    expect(await filterToCorpus(['Ephesians 5:25', 'Colossians 3:13'])).toEqual([
      'Ephesians 5:25',
      'Colossians 3:13',
    ])
  })

  // The hole this closes: a typo in a curated source would otherwise become a
  // citation the model is permitted to make.
  it('drops a citation that does not exist', async () => {
    expect(await filterToCorpus(['Ephesians 5:25', 'Ephesians 7:1'])).toEqual(['Ephesians 5:25'])
  })

  it('drops an unparseable entry', async () => {
    expect(await filterToCorpus(['not a citation'])).toEqual([])
  })

  it('returns empty for empty input without querying', async () => {
    expect(await filterToCorpus([])).toEqual([])
  })
})
```

Add `filterToCorpus` to the `require` of `@/lib/scripture/corpus` at the top of that file.

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest __tests__/scripture-corpus.integration.test.ts`
Expected: FAIL — `filterToCorpus is not a function`.

- [ ] **Step 3: Implement it**

Append to `src/lib/scripture/corpus.ts`:

```ts
/**
 * The allowlist entries that actually exist in the corpus.
 *
 * Retrieval sources are curated, but curation is not proofreading: a typo or a
 * mis-remembered reference in a knowledge-base article would otherwise become
 * a verse the model is permitted to cite, and the guardrail would wave through
 * a citation to a verse that does not exist.
 *
 * Fails closed. If the corpus cannot be read we return nothing rather than
 * everything, so the model cites no scripture at all instead of citing
 * unchecked scripture.
 */
export async function filterToCorpus(
  allowlist: string[],
  translation: string = DEFAULT_TRANSLATION
): Promise<string[]> {
  if (allowlist.length === 0) return []

  const parsed = allowlist
    .map((entry) => ({ entry, citation: normaliseCitation(entry) }))
    .filter((x): x is { entry: string; citation: Citation } => x.citation !== null)
  if (parsed.length === 0) return []

  try {
    const rows = await prisma.scriptureVerse.findMany({
      where: {
        translation,
        OR: parsed.map(({ citation }) => ({
          book: citation.book,
          chapter: citation.chapter,
          verse: citation.verse,
        })),
      },
      select: { book: true, chapter: true, verse: true },
    })
    const present = new Set(rows.map((r) => formatCitation(r)))
    return parsed.filter(({ citation }) => present.has(formatCitation(citation))).map(({ entry }) => entry)
  } catch (err) {
    console.error('[scripture] corpus check unavailable; allowing no citations', err)
    return []
  }
}
```

Add `normaliseCitation` and the `Citation` type to the existing import from `@/lib/scripture/citations`.

- [ ] **Step 4: Confirm green**

Run: `npx jest __tests__/scripture-corpus.integration.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/corpus.ts __tests__/scripture-corpus.integration.test.ts
git commit -m "Check the allowlist against the corpus before trusting it

Retrieval sources are curated, but curation is not proofreading. A typo in a
knowledge-base article became a citable enum value, so the guardrail would
have permitted a citation to a verse that does not exist.

Fails closed: if the corpus cannot be read the allowlist is empty, so the
model cites nothing rather than citing something unchecked.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 10: Verify before sending

The streaming trade-off rested on a false premise. Both clients read the whole body before rendering anything, so streaming bought no perceived speed — while costing the ability to check the answer before the user saw it. Generating the complete object first makes the free-text net a real wall.

**Files:**
- Modify: `src/app/api/chatrestore/chat/route.ts`
- Rewrite: `__tests__/scripture-guardrail.integration.test.ts`

**Interfaces:**
- Consumes: `generateObject` from `ai`; `covenantResponseSchemaFor`; `buildAllowlist`; `filterToCorpus`, `lookupVerses`; `verifyAndSanitiseTurn`; `recordFirewallEvent`.
- Produces: the route returns `NextResponse.json(object)` instead of a text stream. No change to what the clients parse.

- [ ] **Step 1: Read what you are changing**

Read `src/app/api/chatrestore/chat/route.ts` end to end, and both clients' response handling: `src/components/chatrestore/ChatInterface.tsx` and the chat Workspace component. Confirm for yourself that each reads the full body and `JSON.parse`s it — if either consumes a stream incrementally, **stop and report BLOCKED**, because this task's premise fails.

- [ ] **Step 2: Swap the import and add the fallback**

Replace the `streamObject` import with `generateObject`, and add near the other constants:

```ts
/**
 * What we send when the model gives us nothing we can check.
 *
 * Deliberately not an error page. Someone mid-crisis gets a real answer and a
 * route to a person, rather than a spinner that ends in nothing.
 */
const UNVERIFIABLE_TURN = {
  acknowledgement: 'I am here with you.',
  situation_summary: 'I could not put together a reliable answer just now.',
  confirmed_facts: [],
  important_unknowns: [],
  emotional_state: 'unknown',
  risk_level: 'low' as const,
  immediate_grounding_action:
    'Take one slow breath. Nothing has to be decided in the next few minutes.',
  next_steps: ['Tell me again in your own words, and I will try once more.'],
  avoid_actions: [],
  biblical_principle: '',
  scripture_references: [],
  scripture_explanation: '',
  practical_assignment: '',
  personalised_prayer: '',
  recommended_pathway: '',
  follow_up_questions: [],
  human_escalation: {
    required: true,
    category: 'technical',
    reason: 'I could not verify my own answer, so I would rather hand you to a person.',
  },
};
```

- [ ] **Step 3: Build the allowlist against the corpus, and keep the sermon text**

Where `scriptureAllowlist` is currently built, replace it with:

```ts
    // Checked against the corpus before it can constrain anything: a typo in a
    // curated source must never become a verse the model may cite. Fails
    // closed -- if the corpus cannot be read, nothing is citable.
    const scriptureAllowlist = await filterToCorpus(buildAllowlist(allowlistSources));
```

And in the sermon-grounding block, alongside `allowlistSources.push(...)`, accumulate the raw text so the verifier can recognise the pastor's own words:

```ts
          sermonTextForTurn = hits.map((h) => h.content).join('\n');
```

declaring `let sermonTextForTurn = '';` beside `let sermonGrounding`.

- [ ] **Step 4: Generate, verify, then respond**

Replace the whole `const result = await streamObject({ ... })` call and its `onFinish` body, and the trailing `return result.toTextStreamResponse();`, with:

```ts
    // Generated in full, then checked, then sent. The clients already read the
    // entire body before rendering, so streaming bought no perceived speed --
    // it only cost us the chance to catch a fabricated verse before a woman in
    // crisis read it as Scripture.
    const generated = await generateObject({
      model: openai('gpt-4o'),
      schema: covenantResponseSchemaFor(scriptureAllowlist),
      // Pinned, not left to the provider default. Without strict decoding the
      // allowlist enum stops constraining generation at all.
      providerOptions: { openai: { strictJsonSchema: true } },
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.slice(0, -1),
        { ...messages[messages.length - 1], content: guard.text },
      ],
      temperature: 0.7,
    }).catch((err) => {
      console.error('[chat] generation failed', err);
      return null;
    });

    const outcome = await verifyAndSanitiseTurn({
      object: generated?.object,
      allowlist: scriptureAllowlist,
      lookupVerses,
      sermonText: sermonTextForTurn,
    });

    for (const event of outcome.events) {
      recordFirewallEvent({
        subjectId: sessionUser?.subjectId ?? null,
        verdictKind: event.verdictKind,
        ruleId: event.ruleId,
        route: 'chatrestore/chat',
      });
    }

    if (outcome.persisted === null) {
      return NextResponse.json(UNVERIFIABLE_TURN);
    }

    const object = outcome.persisted as Record<string, unknown>;

    await persistAssistantTurn(object);

    return NextResponse.json(object);
```

Move the existing `onFinish` body — the `aiChatMessage.create`, the conversation touch, the case-profile merge, the plan auto-generation and the gamification call — into a local `async function persistAssistantTurn(object: Record<string, unknown>)` declared inside the handler, so it closes over `threadId`, `userId`, `clinical`, `profile` and `existingAssessmentData` exactly as before. Keep every one of its `try`/`catch` blocks: persistence failures must still not fail the user's turn.

The system prompt string is unchanged; extract it to `const systemPrompt = ...` above the call if it is still inline.

- [ ] **Step 5: Rewrite the end-to-end test**

`__tests__/scripture-guardrail.integration.test.ts` calls the old signatures. Rewrite it against the new ones: build an allowlist, run it through `filterToCorpus`, and drive `verifyAndSanitiseTurn` with a real `lookupVerses`. Keep every case it already covers — prose-hidden citation, invented wording, compact-ordinal evasion, corpus-outage degradation, what the user is left holding — and add:

```ts
  it('refuses to send a turn the model could not produce', async () => {
    const result = await verifyAndSanitiseTurn({
      object: undefined,
      allowlist: await filterToCorpus(['Ephesians 5:25']),
      lookupVerses,
    })
    expect(result.persisted).toBeNull()
    expect(result.events[0].ruleId).toBe('schema_rejected')
  })

  it('drops a nonexistent verse from the allowlist before it can be cited', async () => {
    expect(await filterToCorpus(['Ephesians 5:25', 'Ephesians 7:1'])).toEqual(['Ephesians 5:25'])
  })
```

- [ ] **Step 6: Verify**

```bash
npm run typecheck
npx jest __tests__/scripture-guardrail.integration.test.ts __tests__/scripture-turn.test.ts
grep -n "streamObject\|toTextStreamResponse" src/app/api/chatrestore/chat/route.ts || echo "(streaming gone)"
```

Expected: typecheck clean, tests pass, `(streaming gone)`.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/chatrestore/chat/route.ts __tests__/scripture-guardrail.integration.test.ts
git commit -m "Verify the answer before sending it

The streaming trade-off rested on a false premise: both clients read the
whole body before rendering anything, so streaming bought no perceived
speed. It only cost the chance to catch a fabricated verse before a woman in
crisis read it as Scripture.

The route now generates the complete object, hands it to
verifyAndSanitiseTurn, and returns the sanitised result as JSON. The clients
are unchanged. strictJsonSchema is pinned rather than left to the provider
default, because without it the allowlist enum stops constraining generation
at all. When nothing verifiable comes back, the user gets a real reply and
an offer of a person, not a spinner.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 11: Retire the second, unguarded chat route

`/api/chat` tells gpt-4o-mini to "use scripture when appropriate" and asks it for free-text `scripture_references`. Middleware treats it as public and the handler lets `'dummy-user-id'` through. It is a live path with no guardrail and a sign-in bypass, and the pre-launch checklist now claims unverified citations are handled.

**Files:**
- Delete: `src/app/api/chat/route.ts`
- Modify: `src/app/coach/(main)/chat/page.tsx`
- Modify: `src/middleware.ts`
- Delete: `src/lib/covenant-parser.ts` and `__tests__/covenanthelp-parser.test.ts` (only if nothing else references them)

- [ ] **Step 1: Map the callers**

```bash
grep -rn "api/chat\b" src __tests__ --include=*.ts --include=*.tsx | grep -v "api/chatrestore"
grep -rn "parseCovenantMessage" src __tests__ --include=*.ts --include=*.tsx
```

The expected callers are the coach chat page, plus comments in `chat-guard.ts` and `firewall-responses.ts`. **If anything else calls it, stop and report** — this task assumes one caller.

- [ ] **Step 2: Read the coach chat page**

Read `src/app/coach/(main)/chat/page.tsx` in full before changing it. It uses `useChat` against `/api/chat` and renders prose through `parseCovenantMessage`. You are replacing that with a plain `fetch` to the guarded route, which returns the structured object instead.

Requirements, which the implementation must satisfy however the page is best restructured:
- POST to `/api/chatrestore/chat` with `{ messages }` and `Content-Type: application/json`.
- On `401`/`403`, read `code` from the body and send the user to sign-in for `AUTH_REQUIRED`, or to the disclosure for `CONSENT_REQUIRED`. Do not render an error blob at someone mid-conversation.
- Render the returned object's `acknowledgement` as the message body, and keep the existing assessment card fed from the object's own fields rather than from parsed prose.
- The crisis-mode greeting stays client-side and is unchanged.

- [ ] **Step 3: Delete the route and its middleware exemption**

```bash
git rm src/app/api/chat/route.ts
```

In `src/middleware.ts`, remove `/api/chat` from the public-route list. Leave `/api/chatrestore/chat` exactly as it is.

Update the two stale comments that mention the prose route: `src/lib/chat-guard.ts` (the `responseFormat` comment) and `src/lib/firewall-responses.ts` (the prose-variant comment). Say the prose variant served `/api/chat`, which is retired, and that the structured variant is the only one now. **Do not delete `firewallProseResponse` if anything still imports it** — check first.

- [ ] **Step 4: Remove the parser if it is now unused**

Re-run the `parseCovenantMessage` grep. If the coach page no longer imports it and nothing else does:

```bash
git rm src/lib/covenant-parser.ts __tests__/covenanthelp-parser.test.ts
```

If anything still imports it, leave both in place and say so in your report.

- [ ] **Step 5: Verify**

```bash
npm run typecheck
grep -rn "api/chat\b" src --include=*.ts --include=*.tsx | grep -v "api/chatrestore" || echo "(no callers left)"
npx jest
```

Expected: typecheck clean, no remaining callers, full suite green.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "Retire the unguarded second chat route

/api/chat asked gpt-4o-mini for free-text scripture_references, middleware
treated it as public, and the handler accepted a hardcoded 'dummy-user-id'.
A live path with no safety guard, no firewall, no rate limit and no
scripture verification -- while the pre-launch checklist claimed unverified
citations were handled.

The coach chat page now calls the guarded route and renders its structured
reply, so there is one chat path and it is the checked one.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 12: Cleanups

Small, independent corrections. Each is one edit; do them all, then commit once.

**Files:** `next.config.js`, `jest.config.js`, `__tests__/scripture-books.test.ts`, `src/lib/chat-guard.ts`, `__tests__/covenant-plan-scripture.test.ts`, `src/app/api/chatrestore/chat/route.ts`, `src/lib/scripture/citations.ts`, `docs/PRE-LAUNCH-CHECKLIST.md`, `docs/superpowers/specs/2026-09-05-scripture-integrity-design.md`

- [ ] **Step 1: Get the test-only ESM override out of the bundler config**

`next.config.js` gained `'ai'`, `'@ai-sdk'` and `'@workflow/serde'` in `transpilePackages` purely so a test could import `zodSchema`. That changes the production bundle for a test's benefit, and `'@ai-sdk'` is a scope rather than a package name — it means something only to next/jest's generated regex.

In `next.config.js`, restore:

```js
  transpilePackages: ['@auth/prisma-adapter'],
```

and delete the two comment lines that were added about `ai` and `@ai-sdk`.

In `jest.config.js`, wrap the exported config so the override lives with the tests:

```js
// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
const asyncConfig = createJestConfig(customJestConfig)

module.exports = async () => {
  const config = await asyncConfig()
  return {
    ...config,
    // ai and its dependencies are ESM-only, and scripture-schema.test.ts
    // imports zodSchema from `ai` to assert the JSON Schema the model
    // actually receives. This belongs here rather than in
    // next.config.js transpilePackages: the production bundler has no
    // reason to care what the tests import.
    transformIgnorePatterns: [
      '/node_modules/(?!(ai|@ai-sdk|@workflow)/)',
      '^.+\\.module\\.(css|sass|scss)$',
    ],
  }
}
```

Verify with `npx jest __tests__/scripture-schema.test.ts` — it must still pass.

- [ ] **Step 2: Delete the no-op collision test**

In `__tests__/scripture-books.test.ts`, delete the `it('loads without a collision', ...)` case. The ES import at the top of the file already evaluated the module, so the `require()` inside it hits Jest's cache and can never catch a reintroduced collision. The import-time throw is the real guard; a test that asserts nothing is worse than no test.

- [ ] **Step 3: Replace the last NIV line**

In `src/lib/chat-guard.ts`, the crisis payload reads `an ever-present help in trouble` — NIV. WEB reads:

```
God is our refuge and strength, a very present help in trouble.
```

Replace it, keeping the surrounding wording intact.

Then extend `__tests__/covenant-plan-scripture.test.ts` to cover this file too: read both `src/lib/covenant-plan.ts` and `src/lib/chat-guard.ts`, and assert every scripture string in either matches the corpus. Use `quoteMatchesVerse` from `@/lib/scripture/quotes` rather than the deleted `wordingOverlap`.

- [ ] **Step 4: Fence the pathway block**

In the chat route, the pathway module's title, content and reference are interpolated into the system prompt with no delimiters, while the biblical block and sermon grounding are both fenced. Wrap it the same way:

```ts
        pathwayContext = `
[PATHWAY MODULE - BEGIN]
The user is on Day ${profile.pathwayDay} of the '${profile.activePathway}' pathway.
Today's module is: "${module.title}"
Content: ${module.content}
Reference: ${module.reference}

Incorporate this module, explain its scripture in their situation, and
encourage them in this step. Do not introduce scripture from outside the
approved blocks.
[PATHWAY MODULE - END]`;
```

- [ ] **Step 5: Remove the superseded quote helpers**

From `src/lib/scripture/citations.ts`, delete `extractQuotedSpans`, `verifiableQuotes`, `wordingOverlap`, `MIN_VERIFIABLE_QUOTE_TOKENS` and the private `tokens()` helper they shared. `quotes.ts` owns quoting now.

```bash
grep -rn "extractQuotedSpans\|verifiableQuotes\|wordingOverlap\|MIN_VERIFIABLE_QUOTE_TOKENS" src __tests__ || echo "(clean)"
```

Anything still importing them must be updated first.

- [ ] **Step 6: Correct the checklist and the spec**

In `docs/PRE-LAUNCH-CHECKLIST.md`, amend the scripture entry to state that citations are verified **before the response is sent**, and add a line recording that `/api/chat` is retired and `/api/chatrestore/chat` is the only chat path.

In the spec, fix the three drifted facts the review found:
- the seeded count is **31,098**; 31,103 is the corpus line count;
- the corpus **is** committed — the "not committed" paragraph contradicts the retrieval table above it;
- the Components table predates `verify.ts`, `quotes.ts`, `turn.ts`, so rewrite those rows to match what now exists.

- [ ] **Step 7: Verify and commit**

```bash
npm run typecheck && npx jest
git add -A
git commit -m "Cleanups from the final review

Restore next.config.js transpilePackages and move the ESM override into
jest.config.js: the production bundler had been changed so a test could
import zodSchema.

Delete the no-op collision test -- the ES import already evaluated the
module, so its require() hit the cache and could never catch a
reintroduced collision.

Replace the last NIV wording, in the chat-guard crisis payload, and extend
the licensing test to that file so copyrighted text cannot return there
either.

Fence the pathway block like the other two injected contexts, drop the
quote helpers quotes.ts replaced, and correct the checklist and the spec's
drifted facts.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 13: Full verification

- [ ] **Step 1: Suite, types, drift**

```bash
npm run test:db:reset
npm test
npm run typecheck
npm run db:check
```

Expected: every suite green, no type errors, no drift. Record the counts.

- [ ] **Step 2: Production build, isolated**

The user's dev server owns `.next`. Build into a separate directory so it is not disturbed:

```bash
NEXT_DIST_DIR=.next-verify npx next build
```

Expected: compiles, types check, pages generate. Then clean up: `rm -rf .next-verify`, and `git checkout -- tsconfig.json next-env.d.ts` if the build touched them.

- [ ] **Step 3: Confirm the guardrail's own telemetry is queryable**

```bash
docker exec myvow-pg psql -U postgres -d byhigm -tAc "SELECT \"ruleId\", count(*) FROM firewall_events WHERE \"verdictKind\" IN ('scripture_integrity','model_output') GROUP BY 1;"
```

Zero rows on a clean database is the expected result; the point is that the query runs and the column is wide enough for the new names.

- [ ] **Step 4: Hand the live smoke test to the user**

This one cannot be done from here: the chat route requires a signed-in, consented user, and entering a password is not something this agent does. Report to the user, with these exact steps for them:

1. Sign in on the running dev server and open ChatRestore.
2. Ask something whose retrieval supplies a known verse, e.g. *"What does Ephesians 5:25 say about husbands?"*
3. Confirm the reply renders, and that any `scripture_references` shown are verses that were actually retrieved.
4. Then run the query in Step 3 and confirm no `scripture_integrity` rows were written for that clean exchange.

- [ ] **Step 5: Update the ledger and report**

Append the outcome to `.superpowers/sdd/progress.md`, then report to the user: suite counts, build result, what the live smoke test still needs from them, and anything deferred.
