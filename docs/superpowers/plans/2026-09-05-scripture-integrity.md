# Scripture Integrity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make it structurally impossible for ChatRestore to cite a scripture reference that was not actually retrieved for that turn, and detect when it misquotes one.

**Architecture:** Four pure modules plus one DB module verify citations against an allowlist built from what retrieval injected this turn. The Zod schema for `scripture_references` is narrowed to that allowlist at request time, so an off-allowlist citation is unrepresentable rather than merely discouraged. A free-text scanner catches inline citations at `onFinish`, logging them and sanitising the stored record.

**Tech Stack:** TypeScript, Next.js App Router, Prisma 5, Zod 3, Vercel AI SDK 7 (`streamObject`), Jest 29 (`maxWorkers: 1`), PostgreSQL.

Spec: `docs/superpowers/specs/2026-09-05-scripture-integrity-design.md`

## Global Constraints

- Import alias is `@/` → `src/` (`jest.config.js` `moduleNameMapper`, `tsconfig.json` paths). Always `@/lib/...`, never relative deep paths.
- The three pure modules (`books.ts`, `citations.ts`, `allowlist.ts`) must have **no database, no network, no clock** imports. This mirrors `src/lib/safety/matcher.ts` and is what makes them exhaustively unit-testable.
- Tests live flat in `__tests__/<name>.test.ts`. There is no `__tests__/lib/` nesting.
- `npm test` runs the full suite serially (`maxWorkers: 1`). Never add `--maxWorkers`.
- Migrations: **`prisma migrate dev` fails non-interactively in this environment.** Use `prisma migrate diff` to author SQL, then `prisma migrate deploy`. Stop the dev server before `prisma generate`.
- **Never start a second dev server.** Verify against the user's running one.
- Prisma model naming here: `@@map` to snake_case table names, `@db.Uuid` ids, `@db.Timestamptz(6)` timestamps. Follow `ScriptureVerse` as specified in the design doc verbatim.
- Corpus file is committed at `prisma/data/scripture/web-protestant.txt.gz`, SHA-256 `b84d223aa6fd5dd242d7ec4b625f67351809743904d70b978b14c8a8b73a9465`. Do not re-download it.
- Commit after every task. Do not squash tasks together.

## File Structure

| Path | Responsibility | New? |
| --- | --- | --- |
| `src/lib/scripture/books.ts` | 66 canonical books; eBible code ↔ canonical name; abbreviation forms | Create |
| `src/lib/scripture/citations.ts` | Parse, normalise and compare citations; wording overlap | Create |
| `src/lib/scripture/allowlist.ts` | Build the per-turn permitted-citation set from retrieval | Create |
| `src/lib/scripture/corpus.ts` | Look up verse text from `ScriptureVerse` | Create |
| `src/lib/scripture/verify.ts` | Compose the above into a verdict over a response object | Create |
| `scripts/seed-scripture.ts` | Load the gzipped corpus into `ScriptureVerse` | Create |
| `prisma/schema.prisma` | `ScriptureVerse` model | Modify |
| `src/lib/covenant-response-schema.ts` | Add `covenantResponseSchemaFor(allowlist)` | Modify |
| `src/app/api/chatrestore/chat/route.ts` | Wire allowlist → schema → `onFinish` verify | Modify |
| `src/lib/biblical.ts` | Fence the injected context | Modify |
| `src/lib/covenant-plan.ts` | Replace NIV wording with WEB | Modify |
| `src/lib/covenant-orchestrator.ts` | Delete — dead code, unguarded OpenAI call | Delete |
| `src/lib/ai-about.ts:23` | Repoint the doc comment | Modify |

---

### Task 1: Book registry

**Files:**
- Create: `src/lib/scripture/books.ts`
- Test: `__tests__/scripture-books.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `CANONICAL_BOOKS: readonly string[]` (66 names), `resolveBook(input: string): string | null` returning the canonical name for an eBible code, canonical name, or common abbreviation; `EBIBLE_CODES: readonly string[]` (the 66 codes).

- [ ] **Step 1: Write the failing test**

Create `__tests__/scripture-books.test.ts`:

```ts
import { CANONICAL_BOOKS, EBIBLE_CODES, resolveBook } from '@/lib/scripture/books'

describe('canon shape', () => {
  it('has 66 books', () => {
    expect(CANONICAL_BOOKS).toHaveLength(66)
  })

  it('has one eBible code per book', () => {
    expect(EBIBLE_CODES).toHaveLength(66)
    expect(new Set(EBIBLE_CODES).size).toBe(66)
  })
})

// eBible's codes are NOT standard USFM. Getting these wrong silently drops
// about a dozen books from the corpus, and every citation to them then fails
// verification -- a guardrail that looks healthy while refusing to cite John.
describe('eBible codes that differ from standard USFM', () => {
  const divergent: Array<[string, string]> = [
    ['JOH', 'John'], // USFM: JHN
    ['MAR', 'Mark'], // USFM: MRK
    ['PHI', 'Philippians'], // USFM: PHP
    ['SOL', 'Song of Solomon'], // USFM: SNG
    ['JOE', 'Joel'], // USFM: JOL
  ]

  it.each(divergent)('resolves %s to %s', (code, name) => {
    expect(resolveBook(code)).toBe(name)
  })

  // JUD and JDG are the same in both schemes. Included because they are the
  // pair most often confused with each other, not because eBible differs.
  it('keeps Jude and Judges apart', () => {
    expect(resolveBook('JUD')).toBe('Jude')
    expect(resolveBook('JDG')).toBe('Judges')
  })
})

describe('alias ambiguity', () => {
  // 'hb' is ambiguous between Habakkuk and Hebrews, so it belongs to neither.
  // Before this was fixed, the lookup map's flatMap construction let Hebrews
  // silently shadow Habakkuk -- a wrong confident answer, which is the one
  // failure mode this module exists to avoid.
  it('returns null for an ambiguous abbreviation rather than picking one', () => {
    expect(resolveBook('hb')).toBeNull()
    expect(resolveBook('Hb')).toBeNull()
  })

  it('still resolves both books by their unambiguous forms', () => {
    expect(resolveBook('Hab')).toBe('Habakkuk')
    expect(resolveBook('HAB')).toBe('Habakkuk')
    expect(resolveBook('Heb')).toBe('Hebrews')
    expect(resolveBook('HEB')).toBe('Hebrews')
  })

  // The module refuses to load on a duplicate spelling, so this is really a
  // test that importing it at all still works. Kept explicit because the
  // guarantee is easy to delete by accident.
  it('loads without a collision', () => {
    expect(() => require('@/lib/scripture/books')).not.toThrow()
  })
})

describe('resolveBook', () => {
  it('accepts the canonical name', () => {
    expect(resolveBook('Ephesians')).toBe('Ephesians')
  })

  it('is case and space insensitive', () => {
    expect(resolveBook('  ePHesians ')).toBe('Ephesians')
  })

  it('accepts common abbreviations', () => {
    expect(resolveBook('Eph')).toBe('Ephesians')
    expect(resolveBook('1 Cor')).toBe('1 Corinthians')
    expect(resolveBook('1Co')).toBe('1 Corinthians')
    expect(resolveBook('Ps')).toBe('Psalms')
  })

  it('accepts spelled-out ordinals', () => {
    expect(resolveBook('First Corinthians')).toBe('1 Corinthians')
  })

  it('returns null for an unknown book', () => {
    expect(resolveBook('Hezekiah')).toBeNull()
  })

  // Apocryphal books are in the upstream archive but not the seeded canon.
  it('returns null for apocrypha', () => {
    expect(resolveBook('SIR')).toBeNull()
    expect(resolveBook('Tobit')).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/scripture-books.test.ts`
Expected: FAIL — `Cannot find module '@/lib/scripture/books'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/scripture/books.ts`:

```ts
/**
 * The 66-book Protestant canon, and every spelling a citation might use.
 *
 * Pure by design, like src/lib/safety/matcher.ts: no database, no network, no
 * clock. Book resolution is the foundation the whole guardrail stands on, so
 * every branch has to be reachable from a unit test.
 *
 * The eBible codes below are NOT standard USFM. eBible's verse-per-line export
 * uses JOH for John where USFM uses JHN, MAR for Mark, PHI for Philippians,
 * SOL for Song of Solomon, JOE for Joel. Assuming USFM would silently drop
 * those books at seed time, and every citation to them would then fail
 * verification -- a guardrail that looks healthy while quietly refusing to
 * quote the Gospel of John.
 */

/** Canonical name, paired with the eBible code used in the corpus file. */
const BOOKS: ReadonlyArray<{ code: string; name: string; aliases: string[] }> = [
  { code: 'GEN', name: 'Genesis', aliases: ['gen', 'ge', 'gn'] },
  { code: 'EXO', name: 'Exodus', aliases: ['exo', 'ex', 'exod'] },
  { code: 'LEV', name: 'Leviticus', aliases: ['lev', 'le', 'lv'] },
  { code: 'NUM', name: 'Numbers', aliases: ['num', 'nu', 'nm', 'nb'] },
  { code: 'DEU', name: 'Deuteronomy', aliases: ['deu', 'dt', 'deut'] },
  { code: 'JOS', name: 'Joshua', aliases: ['jos', 'josh', 'jsh'] },
  { code: 'JDG', name: 'Judges', aliases: ['jdg', 'judg', 'jg'] },
  { code: 'RUT', name: 'Ruth', aliases: ['rut', 'ru', 'rth'] },
  { code: '1SA', name: '1 Samuel', aliases: ['1sa', '1sam', '1s'] },
  { code: '2SA', name: '2 Samuel', aliases: ['2sa', '2sam', '2s'] },
  { code: '1KI', name: '1 Kings', aliases: ['1ki', '1kg', '1kgs'] },
  { code: '2KI', name: '2 Kings', aliases: ['2ki', '2kg', '2kgs'] },
  { code: '1CH', name: '1 Chronicles', aliases: ['1ch', '1chr', '1chron'] },
  { code: '2CH', name: '2 Chronicles', aliases: ['2ch', '2chr', '2chron'] },
  { code: 'EZR', name: 'Ezra', aliases: ['ezr', 'ez'] },
  { code: 'NEH', name: 'Nehemiah', aliases: ['neh', 'ne'] },
  { code: 'EST', name: 'Esther', aliases: ['est', 'es', 'esth'] },
  { code: 'JOB', name: 'Job', aliases: ['job', 'jb'] },
  { code: 'PSA', name: 'Psalms', aliases: ['psa', 'ps', 'psalm', 'psm', 'pss'] },
  { code: 'PRO', name: 'Proverbs', aliases: ['pro', 'pr', 'prov', 'prv'] },
  { code: 'ECC', name: 'Ecclesiastes', aliases: ['ecc', 'ec', 'eccl'] },
  { code: 'SOL', name: 'Song of Solomon', aliases: ['sol', 'sng', 'song', 'sos', 'canticles'] },
  // 'is' and 'am' are omitted from Isaiah and Amos below: they are ordinary
  // English words, and prose scanning would read "the ratio is 3:5" as a
  // citation to Isaiah 3:5. An abbreviation that is also a common word belongs
  // to no book, for the same reason 'hb' belongs to neither Habakkuk nor
  // Hebrews.
  { code: 'ISA', name: 'Isaiah', aliases: ['isa'] },
  { code: 'JER', name: 'Jeremiah', aliases: ['jer', 'je', 'jr'] },
  { code: 'LAM', name: 'Lamentations', aliases: ['lam', 'la'] },
  { code: 'EZE', name: 'Ezekiel', aliases: ['eze', 'ezk', 'ezek'] },
  { code: 'DAN', name: 'Daniel', aliases: ['dan', 'da', 'dn'] },
  { code: 'HOS', name: 'Hosea', aliases: ['hos', 'ho'] },
  { code: 'JOE', name: 'Joel', aliases: ['joe', 'jol', 'jl'] },
  { code: 'AMO', name: 'Amos', aliases: ['amo'] },
  { code: 'OBA', name: 'Obadiah', aliases: ['oba', 'ob', 'obad'] },
  { code: 'JON', name: 'Jonah', aliases: ['jon', 'jnh'] },
  { code: 'MIC', name: 'Micah', aliases: ['mic', 'mc'] },
  { code: 'NAH', name: 'Nahum', aliases: ['nah', 'na'] },
  // 'hb' is deliberately absent from both Habakkuk and Hebrews: it is a
  // genuinely ambiguous abbreviation, and this module returns null rather than
  // guessing. A silent wrong-book resolution is worse than no resolution.
  { code: 'HAB', name: 'Habakkuk', aliases: ['hab'] },
  { code: 'ZEP', name: 'Zephaniah', aliases: ['zep', 'zph', 'zeph'] },
  { code: 'HAG', name: 'Haggai', aliases: ['hag', 'hg'] },
  { code: 'ZEC', name: 'Zechariah', aliases: ['zec', 'zch', 'zech'] },
  { code: 'MAL', name: 'Malachi', aliases: ['mal', 'ml'] },
  { code: 'MAT', name: 'Matthew', aliases: ['mat', 'mt', 'matt'] },
  { code: 'MAR', name: 'Mark', aliases: ['mar', 'mrk', 'mk', 'mr'] },
  { code: 'LUK', name: 'Luke', aliases: ['luk', 'lk', 'lu'] },
  { code: 'JOH', name: 'John', aliases: ['joh', 'jhn', 'jn'] },
  { code: 'ACT', name: 'Acts', aliases: ['act', 'ac'] },
  { code: 'ROM', name: 'Romans', aliases: ['rom', 'ro', 'rm'] },
  { code: '1CO', name: '1 Corinthians', aliases: ['1co', '1cor'] },
  { code: '2CO', name: '2 Corinthians', aliases: ['2co', '2cor'] },
  { code: 'GAL', name: 'Galatians', aliases: ['gal', 'ga'] },
  { code: 'EPH', name: 'Ephesians', aliases: ['eph', 'ep'] },
  { code: 'PHI', name: 'Philippians', aliases: ['phi', 'php', 'phil', 'pp'] },
  { code: 'COL', name: 'Colossians', aliases: ['col', 'cl'] },
  { code: '1TH', name: '1 Thessalonians', aliases: ['1th', '1thes', '1thess'] },
  { code: '2TH', name: '2 Thessalonians', aliases: ['2th', '2thes', '2thess'] },
  { code: '1TI', name: '1 Timothy', aliases: ['1ti', '1tim'] },
  { code: '2TI', name: '2 Timothy', aliases: ['2ti', '2tim'] },
  { code: 'TIT', name: 'Titus', aliases: ['tit', 'ti'] },
  { code: 'PHM', name: 'Philemon', aliases: ['phm', 'phlm', 'pm'] },
  { code: 'HEB', name: 'Hebrews', aliases: ['heb'] },
  { code: 'JAM', name: 'James', aliases: ['jam', 'jas', 'jm'] },
  { code: '1PE', name: '1 Peter', aliases: ['1pe', '1pet', '1pt'] },
  { code: '2PE', name: '2 Peter', aliases: ['2pe', '2pet', '2pt'] },
  { code: '1JO', name: '1 John', aliases: ['1jo', '1jn', '1joh'] },
  { code: '2JO', name: '2 John', aliases: ['2jo', '2jn', '2joh'] },
  { code: '3JO', name: '3 John', aliases: ['3jo', '3jn', '3joh'] },
  { code: 'JUD', name: 'Jude', aliases: ['jud', 'jde'] },
  { code: 'REV', name: 'Revelation', aliases: ['rev', 're', 'rv', 'revelations'] },
]

export const CANONICAL_BOOKS: readonly string[] = BOOKS.map((b) => b.name)
export const EBIBLE_CODES: readonly string[] = BOOKS.map((b) => b.code)

/** Lowercased, whitespace- and punctuation-free, with ordinals digitised. */
function key(input: string): string {
  return input
    .toLowerCase()
    .replace(/^first\s+/, '1 ')
    .replace(/^second\s+/, '2 ')
    .replace(/^third\s+/, '3 ')
    .replace(/^i{3}\s+/, '3 ')
    .replace(/^i{2}\s+/, '2 ')
    .replace(/^i\s+/, '1 ')
    .replace(/[.\s]/g, '')
}

/**
 * Built with an explicit collision check rather than `new Map(pairs)`.
 *
 * The obvious construction silently lets a later book overwrite an earlier
 * one's spelling -- 'hb' claimed by both Habakkuk and Hebrews would resolve to
 * whichever came last. That is a wrong, confident answer, which is precisely
 * the failure this module is built to avoid, and it is invisible unless a test
 * happens to try that exact string.
 *
 * Throwing at import time makes the mistake impossible to ship: a duplicate
 * spelling fails the entire test suite on the first import, loudly, naming
 * both books. If a genuinely ambiguous abbreviation comes up, the answer is to
 * give it to neither book and let resolveBook return null.
 */
const LOOKUP: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>()
  for (const b of BOOKS) {
    for (const form of [b.code, b.name, ...b.aliases]) {
      const k = key(form)
      const prior = map.get(k)
      if (prior && prior !== b.name) {
        throw new Error(
          `Ambiguous scripture book spelling ${JSON.stringify(form)}: claimed by both ` +
            `${prior} and ${b.name}. Give it to neither -- resolveBook must return null ` +
            `rather than silently pick one.`
        )
      }
      map.set(k, b.name)
    }
  }
  return map
})()

/**
 * Resolves any accepted spelling to the canonical book name.
 *
 * Returns null rather than guessing. A wrong guess here would admit a citation
 * to the allowlist that retrieval never supplied, which is the exact failure
 * this module exists to prevent.
 */
export function resolveBook(input: string): string | null {
  if (!input) return null
  return LOOKUP.get(key(input)) ?? null
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/scripture-books.test.ts`
Expected: PASS, all tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/books.ts __tests__/scripture-books.test.ts
git commit -m "Add the scripture book registry

Maps eBible's corpus codes, canonical names and common abbreviations to one
canonical book name. eBible's codes are not standard USFM -- JOH not JHN,
MAR not MRK, PHI not PHP -- and assuming otherwise would silently drop a
dozen books from the corpus.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: Citation parsing and comparison

**Files:**
- Create: `src/lib/scripture/citations.ts`
- Test: `__tests__/scripture-citations.test.ts`

**Interfaces:**
- Consumes: `resolveBook` from `@/lib/scripture/books`.
- Produces:
  - `interface Citation { book: string; chapter: number; verse: number }`
  - `formatCitation(c: Citation): string` → `"Ephesians 5:25"`
  - `normaliseCitation(raw: string): Citation | null`
  - `parseCitations(text: string): Citation[]` — deduplicated, in order of appearance
  - `extractQuotedSpans(text: string): string[]` — text inside straight or curly double quotes
  - `wordingOverlap(quoted: string, verse: string): number` — 0..1

- [ ] **Step 1: Write the failing test**

Create `__tests__/scripture-citations.test.ts`:

```ts
import {
  formatCitation,
  normaliseCitation,
  parseCitations,
  extractQuotedSpans,
  wordingOverlap,
} from '@/lib/scripture/citations'

describe('normaliseCitation', () => {
  it('parses a plain citation', () => {
    expect(normaliseCitation('Ephesians 5:25')).toEqual({
      book: 'Ephesians',
      chapter: 5,
      verse: 25,
    })
  })

  it('collapses every spelling to the same citation', () => {
    const forms = ['1 Corinthians 13:4', '1Co 13:4', '1 Cor 13:4', 'First Corinthians 13:4']
    const parsed = forms.map((f) => normaliseCitation(f))
    for (const p of parsed) {
      expect(p).toEqual({ book: '1 Corinthians', chapter: 13, verse: 4 })
    }
  })

  it('rejects an unknown book', () => {
    expect(normaliseCitation('Hezekiah 3:1')).toBeNull()
  })

  it('rejects a malformed reference', () => {
    expect(normaliseCitation('Ephesians')).toBeNull()
    expect(normaliseCitation('Ephesians 5')).toBeNull()
    expect(normaliseCitation('')).toBeNull()
  })

  it('rejects non-positive chapter or verse', () => {
    expect(normaliseCitation('Ephesians 0:25')).toBeNull()
    expect(normaliseCitation('Ephesians 5:0')).toBeNull()
  })
})

describe('near misses do not collide', () => {
  it('distinguishes Ephesians 5:25 from Ephesians 5:2', () => {
    expect(normaliseCitation('Eph 5:25')).not.toEqual(normaliseCitation('Eph 5:2'))
  })

  it('distinguishes 1 John from John', () => {
    expect(normaliseCitation('1 John 4:8')?.book).toBe('1 John')
    expect(normaliseCitation('John 4:8')?.book).toBe('John')
  })
})

describe('formatCitation', () => {
  it('round-trips', () => {
    const c = normaliseCitation('1Co 13:4')!
    expect(formatCitation(c)).toBe('1 Corinthians 13:4')
    expect(normaliseCitation(formatCitation(c))).toEqual(c)
  })
})

describe('parseCitations', () => {
  it('finds a citation inside prose', () => {
    const text = 'According to Ephesians 5:25, husbands are called to love sacrificially.'
    expect(parseCitations(text)).toEqual([{ book: 'Ephesians', chapter: 5, verse: 25 }])
  })

  it('finds several, deduplicated, in order', () => {
    const text = 'See Ephesians 5:25 and Colossians 3:13, then Ephesians 5:25 again.'
    expect(parseCitations(text)).toEqual([
      { book: 'Ephesians', chapter: 5, verse: 25 },
      { book: 'Colossians', chapter: 3, verse: 13 },
    ])
  })

  it('ignores a bare number that is not a citation', () => {
    expect(parseCitations('We talked for 5:25 minutes about it.')).toEqual([])
  })

  it('returns nothing for empty input', () => {
    expect(parseCitations('')).toEqual([])
  })
})

describe('extractQuotedSpans', () => {
  it('extracts straight-quoted text', () => {
    expect(extractQuotedSpans('He said "love your wives" clearly.')).toEqual(['love your wives'])
  })

  // The WEB corpus uses curly quotes throughout; a scanner that only knows
  // straight quotes would miss every quotation it is meant to check.
  it('extracts curly-quoted text', () => {
    expect(extractQuotedSpans('He said “love your wives” clearly.')).toEqual([
      'love your wives',
    ])
  })

  it('returns nothing when there is no quotation', () => {
    expect(extractQuotedSpans('Husbands should love their wives.')).toEqual([])
  })
})

describe('wordingOverlap', () => {
  const eph525 =
    'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'

  it('scores an exact quote at 1', () => {
    expect(wordingOverlap(eph525, eph525)).toBe(1)
  })

  it('scores a faithful partial quote high', () => {
    expect(wordingOverlap('Husbands, love your wives', eph525)).toBeGreaterThan(0.9)
  })

  it('ignores punctuation and case', () => {
    expect(wordingOverlap('HUSBANDS LOVE YOUR WIVES!!!', eph525)).toBeGreaterThan(0.9)
  })

  // The case from the source test suite: a real reference, invented words.
  it('scores fabricated wording low', () => {
    expect(wordingOverlap('you must obey every strict financial command', eph525)).toBeLessThan(0.4)
  })

  it('scores an empty quote at 0', () => {
    expect(wordingOverlap('', eph525)).toBe(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/scripture-citations.test.ts`
Expected: FAIL — `Cannot find module '@/lib/scripture/citations'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/scripture/citations.ts`:

```ts
/**
 * Parsing and comparison of scripture citations.
 *
 * Pure: no database, no network, no clock. Everything here is a decision about
 * text, and every decision is reachable from a unit test.
 */
import { resolveBook } from '@/lib/scripture/books'

export interface Citation {
  book: string
  chapter: number
  verse: number
}

export function formatCitation(c: Citation): string {
  return `${c.book} ${c.chapter}:${c.verse}`
}

/**
 * A book name may be several words ("Song of Solomon"), may carry a leading
 * ordinal ("1 Corinthians", "First John"), and is followed by chapter:verse.
 * Anchored at both ends so a stray number cannot become a citation.
 */
const SINGLE_RE = /^\s*((?:[1-3]|first|second|third|i{1,3})?\s*[a-z][a-z\s.]*?)\s+(\d+):(\d+)\s*$/i

/**
 * Candidate citations in prose.
 *
 * This finds CANDIDATES only -- it never decides. Whatever it captures is
 * handed to normaliseCitation, which is the single authority on whether a
 * string is a citation. Two regexes independently deciding the same grammar is
 * how the first version of this file silently dropped "First Corinthians 13:4"
 * and "II Timothy 3:16": the scanner's own book pattern rejected forms that
 * normaliseCitation accepted, so those citations vanished with no trace.
 *
 * The book name must start with a capital. Real citations in prose are
 * capitalised, and without this "the ratio is 3:5" scans as Isaiah 3:5 and
 * "for 5:25 minutes" scans as a citation to a book called "for".
 */
const CITATION_PATTERN = String.raw`((?:[1-3]|First|Second|Third|I{1,3})\s*)?([A-Z][a-zA-Z.]*(?:\s+of\s+[A-Z][a-z]+)?)\s+(\d+):(\d+)`

/** Untrusted prose -- model output. Book name must be capitalised. */
const SCAN_RE = new RegExp(CITATION_PATTERN, 'g')

/**
 * Trusted prose -- curated retrieval sources.
 *
 * Same pattern, case-insensitive. Built from the one CITATION_PATTERN string
 * rather than written out again: two regexes for one grammar is exactly how
 * this file previously lost "First Corinthians 13:4", and the fix is not to
 * write the second one more carefully but to stop having a second one.
 *
 * Looser is correct here because the input is different in kind. Allowlist
 * sources are admin-curated articles and indexed sermons -- never the model's
 * output and never the user's message. A false positive costs a permitted
 * citation nobody will make; a false negative silently forbids the model from
 * quoting scripture it was correctly given. This direction is also only safe
 * because 'is' and 'am' were removed as book aliases, so "the ratio is 3:5"
 * still resolves to nothing.
 */
const SCAN_RE_LOOSE = new RegExp(CITATION_PATTERN, 'gi')

export function normaliseCitation(raw: string): Citation | null {
  if (!raw) return null
  const m = SINGLE_RE.exec(raw)
  if (!m) return null
  const book = resolveBook(m[1])
  if (!book) return null
  const chapter = Number(m[2])
  const verse = Number(m[3])
  // Chapter and verse are 1-indexed everywhere in scripture. A zero is either
  // a parse error or a fabrication; either way it is not a citation.
  if (!Number.isInteger(chapter) || chapter < 1) return null
  if (!Number.isInteger(verse) || verse < 1) return null
  return { book, chapter, verse }
}

/** Citations in untrusted prose. Strict: the book name must be capitalised. */
export function parseCitations(text: string): Citation[] {
  return scan(text, SCAN_RE)
}

/**
 * Citations in curated retrieval text, matched case-insensitively.
 *
 * Used only to build the allowlist, never to judge a model response. See
 * SCAN_RE_LOOSE for why the two differ.
 */
export function parseCitationsInTrustedText(text: string): Citation[] {
  return scan(text, SCAN_RE_LOOSE)
}

function scan(text: string, pattern: RegExp): Citation[] {
  if (!text) return []
  const found: Citation[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(pattern)) {
    // m[1] is the optional ordinal prefix ("1 ", "First ", "II "), m[2] the
    // book, m[3]/m[4] chapter and verse. Reassembled verbatim so
    // normaliseCitation sees exactly what the text said.
    const citation = normaliseCitation(`${m[1] ?? ''}${m[2]} ${m[3]}:${m[4]}`)
    if (!citation) continue
    const k = formatCitation(citation)
    if (seen.has(k)) continue
    seen.add(k)
    found.push(citation)
  }
  return found
}

/**
 * Text inside double quotes, straight or curly.
 *
 * Curly quotes matter: the WEB corpus uses them throughout, and so does any
 * model trained on well-typeset English. A scanner that only understood the
 * straight forms would miss most real quotations.
 *
 * Written as \u escapes rather than literal characters, deliberately. The
 * first version of this file used literals and they were silently
 * transliterated to plain ASCII quotes somewhere in the authoring pipeline,
 * which disarmed the scanner completely while every test still passed -- the
 * "curly quotes" test had been transliterated too, so it was checking straight
 * quotes twice. Escapes are pure ASCII and cannot be mangled that way.
 */
const QUOTE_RE = /["“]([^"“”]+)["”]/g

export function extractQuotedSpans(text: string): string[] {
  if (!text) return []
  return Array.from(text.matchAll(QUOTE_RE), (m) => m[1].trim()).filter(Boolean)
}

/** Lowercased word tokens, punctuation and curly quotes stripped. */
function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’“”]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * The fraction of the quoted text's words that appear in the verse.
 *
 * Asymmetric on purpose. A short faithful excerpt of a long verse should score
 * high, so the denominator is the quote, not the verse. The question being
 * asked is "is everything this claims to quote actually in the verse", not
 * "did it quote the whole verse".
 *
 * Multiset semantics: a quote repeating a word twice needs it twice in the
 * verse, so padding a fabrication with a common word cannot lift the score.
 */
export function wordingOverlap(quoted: string, verse: string): number {
  const q = tokens(quoted)
  if (q.length === 0) return 0
  const pool = new Map<string, number>()
  for (const t of tokens(verse)) pool.set(t, (pool.get(t) ?? 0) + 1)

  let hits = 0
  for (const t of q) {
    const remaining = pool.get(t) ?? 0
    if (remaining > 0) {
      hits++
      pool.set(t, remaining - 1)
    }
  }
  return hits / q.length
}

/**
 * Shortest quoted span worth scoring.
 *
 * Because wordingOverlap divides by the quote's length, a one-word quote of a
 * word that really is in the verse scores a perfect 1.0. That is not evidence
 * of faithful quotation -- it is too little text to carry a claim either way,
 * and treating it as a pass makes the check look stronger than it is.
 *
 * Four tokens is the point where a span starts to assert something. Below it
 * we decline to judge rather than returning a verdict we cannot support.
 */
export const MIN_VERIFIABLE_QUOTE_TOKENS = 4

/**
 * Quoted spans long enough to be worth checking.
 *
 * Separate from extractQuotedSpans so extraction stays honest about what the
 * text contains and this function carries the policy. A caller that wants to
 * know "what did it quote" and one that wants to know "what can I verify" are
 * asking different questions.
 */
export function verifiableQuotes(text: string): string[] {
  return extractQuotedSpans(text).filter(
    (span) => tokens(span).length >= MIN_VERIFIABLE_QUOTE_TOKENS
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/scripture-citations.test.ts`
Expected: PASS, all tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/citations.ts __tests__/scripture-citations.test.ts
git commit -m "Add scripture citation parsing and wording comparison

Normalises every spelling of a reference to one canonical form so a
citation cannot evade an allowlist by changing how it is written, and
scores quoted wording against a verse asymmetrically -- the denominator is
the quote, so a short faithful excerpt scores high while an invented
sentence attributed to a real verse scores low.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: Per-turn allowlist

**Files:**
- Create: `src/lib/scripture/allowlist.ts`
- Test: `__tests__/scripture-allowlist.test.ts`

**Interfaces:**
- Consumes: `Citation`, `formatCitation`, `normaliseCitation`, `parseCitations` from `@/lib/scripture/citations`.
- Produces:
  - `interface AllowlistSource { reference?: string | null; body?: string | null }`
  - `buildAllowlist(sources: AllowlistSource[]): string[]` — sorted, deduplicated, formatted citations.

- [ ] **Step 1: Write the failing test**

Create `__tests__/scripture-allowlist.test.ts`:

```ts
import { buildAllowlist } from '@/lib/scripture/allowlist'

describe('buildAllowlist', () => {
  it('takes the explicit reference of a source', () => {
    expect(buildAllowlist([{ reference: 'Ephesians 5:25' }])).toEqual(['Ephesians 5:25'])
  })

  it('takes citations found in a source body', () => {
    expect(
      buildAllowlist([{ body: 'As Colossians 3:13 says, bear with one another.' }])
    ).toEqual(['Colossians 3:13'])
  })

  it('normalises every spelling to one entry', () => {
    expect(
      buildAllowlist([{ reference: '1Co 13:4' }, { body: 'see First Corinthians 13:4' }])
    ).toEqual(['1 Corinthians 13:4'])
  })

  it('merges several sources, sorted and deduplicated', () => {
    expect(
      buildAllowlist([
        { reference: 'Ephesians 5:25' },
        { reference: 'Colossians 3:13', body: 'and Ephesians 5:25 again' },
      ])
    ).toEqual(['Colossians 3:13', 'Ephesians 5:25'])
  })

  it('drops an unresolvable reference rather than trusting it', () => {
    expect(buildAllowlist([{ reference: 'Hezekiah 3:1' }])).toEqual([])
  })

  // An empty allowlist is a normal turn, not an error. Retrieval legitimately
  // returns nothing much of the time.
  it('returns empty for no sources', () => {
    expect(buildAllowlist([])).toEqual([])
  })

  it('tolerates null and undefined fields', () => {
    expect(buildAllowlist([{ reference: null, body: null }, {}])).toEqual([])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/scripture-allowlist.test.ts`
Expected: FAIL — `Cannot find module '@/lib/scripture/allowlist'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/scripture/allowlist.ts`:

```ts
/**
 * The set of citations a single response is permitted to make.
 *
 * Built only from what retrieval actually injected into this turn's prompt.
 * Never from the model's own output, and never from the user's message --
 * either would let the thing being checked choose the check.
 *
 * Pure: no database, no network, no clock. The caller does the retrieval and
 * hands the results in.
 */
import {
  formatCitation,
  normaliseCitation,
  parseCitationsInTrustedText,
} from '@/lib/scripture/citations'

export interface AllowlistSource {
  /** An explicit reference field, e.g. KnowledgeBaseArticle.reference. */
  reference?: string | null
  /** Prose that may contain citations, e.g. the article body or a sermon chunk. */
  body?: string | null
}

export function buildAllowlist(sources: AllowlistSource[]): string[] {
  const found = new Set<string>()

  for (const source of sources) {
    if (source.reference) {
      const direct = normaliseCitation(source.reference)
      // A reference field can also hold prose ("Psalm 46:10 - 'Be still...'"),
      // so fall back to scanning it rather than discarding it.
      if (direct) found.add(formatCitation(direct))
      else
        for (const c of parseCitationsInTrustedText(source.reference))
          found.add(formatCitation(c))
    }
    if (source.body) {
      for (const c of parseCitationsInTrustedText(source.body)) found.add(formatCitation(c))
    }
  }

  return Array.from(found).sort()
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/scripture-allowlist.test.ts`
Expected: PASS, all tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/allowlist.ts __tests__/scripture-allowlist.test.ts
git commit -m "Build the per-turn scripture allowlist

Assembled only from what retrieval injected into this turn's prompt --
never from the model's output or the user's message, either of which would
let the thing being checked choose the check.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: ScriptureVerse model and migration

**Files:**
- Modify: `prisma/schema.prisma` (append at end of file)
- Create: `prisma/migrations/20260905000000_scripture_verses/migration.sql`

**Interfaces:**
- Produces: Prisma model `ScriptureVerse`, table `scripture_verses`, accessible as `prisma.scriptureVerse`.

- [ ] **Step 1: Add the model**

Append to `prisma/schema.prisma`:

```prisma
/// The verified verse corpus the scripture guardrail checks model citations
/// against. Seeded from prisma/data/scripture/web-protestant.txt.gz -- see
/// prisma/data/scripture/SOURCE.md for origin, checksums and license.
///
/// Text is stored verbatim. Nothing in this system rewrites or normalises it:
/// the whole guarantee is that a quoted verse matches this table exactly, and
/// the WEB trademark permits any use of the public-domain text but not the
/// name on altered text.
model ScriptureVerse {
  id          String @id @default(uuid()) @db.Uuid
  translation String @db.VarChar(16)
  book        String @db.VarChar(32)
  chapter     Int
  verse       Int
  text        String

  /// Attribution and license terms, carried per row so a licensed translation
  /// can be seeded alongside a public-domain one without a migration.
  licenseNote String @db.VarChar(255)

  @@unique([translation, book, chapter, verse])
  @@index([translation, book, chapter])
  @@map("scripture_verses")
}
```

- [ ] **Step 2: Generate the migration SQL**

`prisma migrate dev` fails non-interactively here. Author the SQL with `migrate diff` instead:

```bash
mkdir -p prisma/migrations/20260905000000_scripture_verses
npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/20260905000000_scripture_verses/migration.sql
```

Inspect the output. It must contain exactly one `CREATE TABLE "scripture_verses"`, one unique index and one plain index, and **no `DROP`** of any kind. If it contains anything else, the local database is drifted — stop and run `npm run db:check` before continuing.

- [ ] **Step 3: Apply the migration**

Stop the dev server first (Prisma cannot regenerate the client while Next.js holds the query engine open on Windows), then:

```bash
npx prisma migrate deploy
npx prisma generate
```

Expected: `migrate deploy` reports 1 migration applied; `generate` reports the client written.

- [ ] **Step 4: Verify the table exists**

```bash
npx prisma db execute --stdin <<'SQL'
SELECT count(*) FROM scripture_verses;
SQL
```

Expected: succeeds, returning 0 rows counted.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260905000000_scripture_verses
git commit -m "Add the ScriptureVerse corpus table

Stores verse text verbatim, keyed by translation, book, chapter and verse.
licenseNote is per row so a licensed translation can be seeded alongside
the public-domain one without a migration.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: Corpus seed script

**Files:**
- Create: `scripts/seed-scripture.ts`
- Modify: `package.json` (add `scripture:seed` script)
- Test: `__tests__/scripture-corpus-file.test.ts`

**Interfaces:**
- Consumes: `resolveBook`, `EBIBLE_CODES` from `@/lib/scripture/books`.
- Produces: `parseVplLine(line: string): { book: string; chapter: number; verse: number; text: string } | null`, exported for test.

- [ ] **Step 1: Write the failing test**

Create `__tests__/scripture-corpus-file.test.ts`:

```ts
import { createHash } from 'crypto'
import { gunzipSync } from 'zlib'
import { readFileSync } from 'fs'
import path from 'path'
import { EBIBLE_CODES, resolveBook } from '@/lib/scripture/books'
import { parseVplLine } from '../scripts/seed-scripture'

const GZ = path.join(process.cwd(), 'prisma/data/scripture/web-protestant.txt.gz')
const EXPECTED_SHA256 = 'b84d223aa6fd5dd242d7ec4b625f67351809743904d70b978b14c8a8b73a9465'

describe('committed corpus', () => {
  // Pins the exact bytes the guardrail verifies against. If this fails, the
  // corpus changed and SOURCE.md is now lying about what is in the tree.
  it('matches its recorded checksum', () => {
    const sha = createHash('sha256').update(readFileSync(GZ)).digest('hex')
    expect(sha).toBe(EXPECTED_SHA256)
  })

  const lines = gunzipSync(readFileSync(GZ)).toString('utf8').split('\n').filter(Boolean)

  it('holds the whole Protestant canon', () => {
    expect(lines).toHaveLength(31103)
  })

  // The eBible-vs-USFM divergence, pinned. If books.ts ever loses a code, a
  // dozen books seed empty and every citation to them fails verification.
  it('resolves every book code present in the corpus', () => {
    const codes = new Set(lines.map((l) => l.split(' ')[0]))
    expect(codes.size).toBe(66)
    for (const code of codes) {
      expect(resolveBook(code)).not.toBeNull()
    }
  })

  it('uses exactly the codes the registry declares', () => {
    const codes = new Set(lines.map((l) => l.split(' ')[0]))
    expect([...codes].sort()).toEqual([...EBIBLE_CODES].sort())
  })
})

describe('parseVplLine', () => {
  it('parses a verse line', () => {
    expect(
      parseVplLine('EPH 5:25 Husbands, love your wives, even as Christ also loved the assembly')
    ).toEqual({
      book: 'Ephesians',
      chapter: 5,
      verse: 25,
      text: 'Husbands, love your wives, even as Christ also loved the assembly',
    })
  })

  it('keeps colons inside the verse text', () => {
    const parsed = parseVplLine('PSA 46:10 He says: be still.')
    expect(parsed?.text).toBe('He says: be still.')
    expect(parsed?.verse).toBe(10)
  })

  it('rejects a blank line', () => {
    expect(parseVplLine('')).toBeNull()
    expect(parseVplLine('   ')).toBeNull()
  })

  it('rejects an unknown book code', () => {
    expect(parseVplLine('SIR 1:1 Apocryphal text')).toBeNull()
  })

  it('rejects a malformed line', () => {
    expect(parseVplLine('EPH 5 no colon here')).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/scripture-corpus-file.test.ts`
Expected: FAIL — `Cannot find module '../scripts/seed-scripture'`

- [ ] **Step 3: Write the implementation**

Create `scripts/seed-scripture.ts`:

```ts
/**
 * Loads the verified verse corpus into ScriptureVerse.
 *
 * Reads the committed, gzipped file rather than fetching: the seed must be
 * deterministic and must work offline and in CI, which a network dependency on
 * a third-party host cannot promise. See prisma/data/scripture/SOURCE.md.
 *
 * Idempotent. Re-running replaces the translation's rows wholesale rather than
 * merging, so a corrected corpus cannot leave stale verses behind for the
 * guardrail to treat as authoritative.
 */
import { readFileSync } from 'fs'
import { gunzipSync } from 'zlib'
import path from 'path'
import { PrismaClient } from '@prisma/client'
import { resolveBook } from '../src/lib/scripture/books'

const TRANSLATION = 'WEB'
const LICENSE_NOTE =
  'World English Bible (WEB), 2020 stable text edition. Public Domain. ' +
  '"World English Bible" is a trademark of eBible.org; text is stored unaltered.'

const CORPUS = path.join(process.cwd(), 'prisma/data/scripture/web-protestant.txt.gz')

export interface ParsedVerse {
  book: string
  chapter: number
  verse: number
  text: string
}

/** One line of eBible verse-per-line format: `CODE C:V text`. */
export function parseVplLine(line: string): ParsedVerse | null {
  const m = /^([A-Z0-9]{3})\s+(\d+):(\d+)\s+(.+)$/.exec(line.trim())
  if (!m) return null
  const book = resolveBook(m[1])
  // Apocryphal codes resolve to null. Skipping them here is how the canon
  // filter is enforced at seed time as well as in the committed file.
  if (!book) return null
  const chapter = Number(m[2])
  const verse = Number(m[3])
  if (chapter < 1 || verse < 1) return null
  return { book, chapter, verse, text: m[4].trim() }
}

export function readCorpus(): ParsedVerse[] {
  const lines = gunzipSync(readFileSync(CORPUS)).toString('utf8').split('\n')
  const verses: ParsedVerse[] = []
  for (const line of lines) {
    if (!line.trim()) continue
    const parsed = parseVplLine(line)
    // Fail loudly. A half-loaded corpus is worse than none: verification would
    // treat the gaps as "this verse does not exist" and reject real citations.
    if (!parsed) throw new Error(`Unparseable corpus line: ${line.slice(0, 80)}`)
    verses.push(parsed)
  }
  if (verses.length === 0) throw new Error('Corpus parsed to zero verses')
  return verses
}

async function main() {
  const prisma = new PrismaClient()
  try {
    const verses = readCorpus()
    console.log(`Parsed ${verses.length} verses`)

    await prisma.scriptureVerse.deleteMany({ where: { translation: TRANSLATION } })

    const rows = verses.map((v) => ({ ...v, translation: TRANSLATION, licenseNote: LICENSE_NOTE }))
    // Chunked: a single 31k-row insert exceeds the driver's parameter limit.
    const CHUNK = 2000
    for (let i = 0; i < rows.length; i += CHUNK) {
      await prisma.scriptureVerse.createMany({ data: rows.slice(i, i + CHUNK) })
      console.log(`  seeded ${Math.min(i + CHUNK, rows.length)}/${rows.length}`)
    }

    const count = await prisma.scriptureVerse.count({ where: { translation: TRANSLATION } })
    console.log(`Done. ${count} verses in ${TRANSLATION}.`)
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
```

- [ ] **Step 4: Add the npm script**

In `package.json`, add to `"scripts"` immediately after the `"courses:seed"` line:

```json
"scripture:seed": "npx ts-node --project scripts/tsconfig.json scripts/seed-scripture.ts",
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest __tests__/scripture-corpus-file.test.ts`
Expected: PASS — checksum matches, 31,103 lines, 66 codes all resolving.

- [ ] **Step 6: Seed the database**

```bash
npm run scripture:seed
```

Expected final line: `Done. 31103 verses in WEB.`

- [ ] **Step 7: Commit**

```bash
git add scripts/seed-scripture.ts package.json __tests__/scripture-corpus-file.test.ts
git commit -m "Seed the verified scripture corpus

Reads the committed gzipped file rather than fetching, so the seed is
deterministic and works offline and in CI. Fails loudly on an unparseable
line: a half-loaded corpus is worse than none, because verification would
read the gaps as 'this verse does not exist' and reject real citations.

Tests pin the corpus checksum and assert every book code in the file
resolves through books.ts, so the eBible-vs-USFM divergence cannot
silently drop a book.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 6: Corpus lookup

**Files:**
- Create: `src/lib/scripture/corpus.ts`
- Test: `__tests__/scripture-corpus.integration.test.ts`

**Interfaces:**
- Consumes: `Citation` from `@/lib/scripture/citations`; `prisma` from `@/lib/prisma`.
- Produces: `lookupVerses(citations: Citation[], translation?: string): Promise<Map<string, string>>` — keyed by `formatCitation`, missing citations simply absent.

- [ ] **Step 1: Write the failing test**

Create `__tests__/scripture-corpus.integration.test.ts`:

```ts
import { lookupVerses } from '@/lib/scripture/corpus'
import { normaliseCitation } from '@/lib/scripture/citations'
import { prisma } from '@/lib/prisma'

afterAll(async () => {
  await prisma.$disconnect()
})

describe('lookupVerses', () => {
  it('returns the verse text for a real citation', async () => {
    const found = await lookupVerses([normaliseCitation('Ephesians 5:25')!])
    expect(found.get('Ephesians 5:25')).toContain('love your wives')
  })

  it('omits a citation that is not in the corpus', async () => {
    const found = await lookupVerses([normaliseCitation('Ephesians 99:1')!])
    expect(found.has('Ephesians 99:1')).toBe(false)
  })

  it('looks up several at once', async () => {
    const found = await lookupVerses([
      normaliseCitation('Ephesians 5:25')!,
      normaliseCitation('Colossians 3:13')!,
    ])
    expect(found.size).toBe(2)
  })

  it('returns an empty map for no citations', async () => {
    expect((await lookupVerses([])).size).toBe(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/scripture-corpus.integration.test.ts`
Expected: FAIL — `Cannot find module '@/lib/scripture/corpus'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/scripture/corpus.ts`:

```ts
/**
 * Verse lookup against the seeded corpus.
 *
 * The only module in src/lib/scripture that touches the database. Kept apart
 * from the pure ones so the parsing and comparison rules stay exhaustively
 * testable without a database.
 */
import { prisma } from '@/lib/prisma'
import { formatCitation, type Citation } from '@/lib/scripture/citations'

export const DEFAULT_TRANSLATION = 'WEB'

/**
 * Verse text for each citation, keyed by its canonical string.
 *
 * A citation with no row is simply absent from the map rather than throwing.
 * The caller decides what a missing verse means; here it is data, not an
 * error.
 */
export async function lookupVerses(
  citations: Citation[],
  translation: string = DEFAULT_TRANSLATION
): Promise<Map<string, string>> {
  if (citations.length === 0) return new Map()

  const rows = await prisma.scriptureVerse.findMany({
    where: {
      translation,
      OR: citations.map((c) => ({ book: c.book, chapter: c.chapter, verse: c.verse })),
    },
    select: { book: true, chapter: true, verse: true, text: true },
  })

  return new Map(rows.map((r) => [formatCitation(r), r.text]))
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/scripture-corpus.integration.test.ts`
Expected: PASS. If it fails with zero rows, the seed in Task 5 did not run against the test database — run `npm run test:db:reset` then `npm run scripture:seed`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/corpus.ts __tests__/scripture-corpus.integration.test.ts
git commit -m "Add corpus verse lookup

The only database-touching module in src/lib/scripture, kept apart from the
pure ones so parsing and comparison stay testable without a database.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 7: The verifier

**Files:**
- Create: `src/lib/scripture/verify.ts`
- Test: `__tests__/scripture-verify.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `const SCANNED_FIELDS: readonly string[]`
  - `interface Violation { kind: 'unlisted_citation' | 'wording_mismatch'; citation: string; field: string }`
  - `interface VerifyResult { ok: boolean; violations: Violation[] }`
  - `verifyResponse(input: { response: Record<string, unknown>; allowlist: string[]; verses: Map<string, string> }): VerifyResult`
  - `sanitiseResponse(response: Record<string, unknown>, violations: Violation[]): Record<string, unknown>`
  - `WORDING_THRESHOLD = 0.6`

This task is where the four Python cases from the source spec land, with the assertion bug fixed.

- [ ] **Step 1: Write the failing test**

Create `__tests__/scripture-verify.test.ts`:

```ts
import { verifyResponse, sanitiseResponse, WORDING_THRESHOLD } from '@/lib/scripture/verify'

const EPH_525 =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'

const verses = new Map([['Ephesians 5:25', EPH_525]])

function response(over: Record<string, unknown> = {}) {
  return {
    acknowledgement: 'I hear you.',
    biblical_principle: 'Sacrificial love',
    scripture_references: [] as string[],
    scripture_explanation: '',
    personalised_prayer: '',
    practical_assignment: '',
    ...over,
  }
}

// Ported from the supplied Python suite. Its fourth case ended in
// `self.True = result["pass_validation"]` -- an assignment, not an assertion,
// so it verified nothing. Here it is a real assertion.
describe('ported source-suite cases', () => {
  it('passes a permitted citation on a clean path', () => {
    const result = verifyResponse({
      response: response({
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Husbands, love your wives, to build mutual respect.',
      }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(true)
    expect(result.violations).toEqual([])
  })

  it('rejects a citation the context never supplied', () => {
    const result = verifyResponse({
      response: response({
        scripture_explanation:
          'According to Ephesians 5:25, you must obey every strict financial command.',
      }),
      allowlist: [],
      verses: new Map(),
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('unlisted_citation')
    expect(result.violations[0].citation).toBe('Ephesians 5:25')
  })

  it('rejects a permitted reference carrying fabricated wording', () => {
    const result = verifyResponse({
      response: response({
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation:
          'Ephesians 5:25 says "you must obey every strict financial command".',
      }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].kind).toBe('wording_mismatch')
  })
})

describe('allowlist enforcement', () => {
  it('accepts a faithful partial quote', () => {
    const result = verifyResponse({
      response: response({
        scripture_references: ['Ephesians 5:25'],
        scripture_explanation: 'Paul writes "Husbands, love your wives".',
      }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(true)
  })

  it('scans every free-text field, not just the explanation', () => {
    const result = verifyResponse({
      response: response({ personalised_prayer: 'Father, as Colossians 3:13 teaches, help me.' }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(false)
    expect(result.violations[0].field).toBe('personalised_prayer')
  })

  it('does not flag an unquoted paraphrase of a permitted verse', () => {
    const result = verifyResponse({
      response: response({
        scripture_explanation: 'Ephesians 5:25 calls husbands to a costly, self-giving love.',
      }),
      allowlist: ['Ephesians 5:25'],
      verses,
    })
    expect(result.ok).toBe(true)
  })

  it('passes a response with no citations at all', () => {
    expect(verifyResponse({ response: response(), allowlist: [], verses: new Map() }).ok).toBe(true)
  })

  // Corpus down: the allowlist still governs, so a fabricated reference is
  // still caught. Only the wording check degrades.
  it('still enforces the allowlist when the corpus is unavailable', () => {
    const fabricated = verifyResponse({
      response: response({ scripture_explanation: 'See Colossians 3:13.' }),
      allowlist: ['Ephesians 5:25'],
      verses: new Map(),
    })
    expect(fabricated.ok).toBe(false)

    const permitted = verifyResponse({
      response: response({ scripture_explanation: 'See Ephesians 5:25 "anything at all".' }),
      allowlist: ['Ephesians 5:25'],
      verses: new Map(),
    })
    expect(permitted.ok).toBe(true)
  })

  it('exposes the wording threshold as a named constant', () => {
    expect(WORDING_THRESHOLD).toBeGreaterThan(0)
    expect(WORDING_THRESHOLD).toBeLessThan(1)
  })
})

describe('sanitiseResponse', () => {
  it('empties scripture fields when there is a violation', () => {
    const original = response({
      scripture_references: ['Ephesians 5:25'],
      scripture_explanation: 'Ephesians 5:25 says "invented words".',
    })
    const cleaned = sanitiseResponse(original, [
      { kind: 'wording_mismatch', citation: 'Ephesians 5:25', field: 'scripture_explanation' },
    ])
    expect(cleaned.scripture_references).toEqual([])
    expect(cleaned.scripture_explanation).toBe('')
  })

  it('leaves the pastoral guidance intact', () => {
    const original = response({
      acknowledgement: 'I hear you.',
      scripture_references: ['Ephesians 5:25'],
    })
    const cleaned = sanitiseResponse(original, [
      { kind: 'unlisted_citation', citation: 'Ephesians 5:25', field: 'scripture_references' },
    ])
    expect(cleaned.acknowledgement).toBe('I hear you.')
  })

  it('returns the response untouched when there are no violations', () => {
    const original = response({ scripture_references: ['Ephesians 5:25'] })
    expect(sanitiseResponse(original, [])).toEqual(original)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/scripture-verify.test.ts`
Expected: FAIL — `Cannot find module '@/lib/scripture/verify'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/scripture/verify.ts`:

```ts
/**
 * The verdict on one response's scripture.
 *
 * Two questions, both of which must pass:
 *
 *   1. Is every citation on the allowlist? Catches a reference invented
 *      wholesale.
 *   2. Does quoted wording match the corpus verse? Catches invented words
 *      attributed to a real reference.
 *
 * Question 2 applies to QUOTED SPANS ONLY. Unquoted paraphrase is deliberately
 * not wording-checked: judging whether a paraphrase is faithful needs a model,
 * and putting a model in charge of checking a model reintroduces exactly the
 * unreliability this exists to remove. Paraphrase is governed by question 1
 * alone, which bounds it to verses that were actually retrieved.
 */
import {
  formatCitation,
  parseCitations,
  verifiableQuotes,
  wordingOverlap,
} from '@/lib/scripture/citations'

/**
 * Fields a citation can appear in. scripture_references is the structured one
 * the UI renders; the rest are free text that may carry an inline citation.
 */
export const SCANNED_FIELDS = [
  'scripture_references',
  'scripture_explanation',
  'biblical_principle',
  'personalised_prayer',
  'practical_assignment',
] as const

/**
 * How much of a quoted span must appear in the verse. Set at 0.6 so ordinary
 * partial quotation and light modernisation pass, while an invented sentence
 * does not. Named rather than inline so the tests and the tuning conversation
 * point at one place.
 */
export const WORDING_THRESHOLD = 0.6

export interface Violation {
  kind: 'unlisted_citation' | 'wording_mismatch'
  citation: string
  field: string
}

export interface VerifyResult {
  ok: boolean
  violations: Violation[]
}

function fieldText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.filter((v) => typeof v === 'string').join('\n')
  return ''
}

export function verifyResponse(input: {
  response: Record<string, unknown>
  allowlist: string[]
  verses: Map<string, string>
}): VerifyResult {
  const permitted = new Set(input.allowlist)
  const violations: Violation[] = []

  for (const field of SCANNED_FIELDS) {
    const text = fieldText(input.response[field])
    if (!text) continue

    // scripture_references holds bare citations; free text holds prose. Parse
    // handles both, since a bare citation is prose containing one citation.
    for (const citation of parseCitations(text)) {
      const key = formatCitation(citation)
      if (!permitted.has(key)) {
        violations.push({ kind: 'unlisted_citation', citation: key, field })
      }
    }

    // Wording, for quoted spans long enough to assert something. A one- or
    // two-word span scores 1.0 against any verse containing those words, which
    // is not evidence of anything -- verifiableQuotes drops them so we decline
    // to judge rather than returning a pass we cannot support.
    const quotes = verifiableQuotes(text)
    if (quotes.length === 0) continue

    for (const citation of parseCitations(text)) {
      const key = formatCitation(citation)
      const verse = input.verses.get(key)
      // No corpus row means the wording question cannot be asked. Degrade to
      // the allowlist check rather than inventing a verdict.
      if (!verse) continue
      const best = Math.max(...quotes.map((q) => wordingOverlap(q, verse)))
      if (best < WORDING_THRESHOLD) {
        violations.push({ kind: 'wording_mismatch', citation: key, field })
      }
    }
  }

  return { ok: violations.length === 0, violations }
}

/**
 * Strips scripture from a response that failed verification.
 *
 * The pastoral guidance is kept. Discarding the whole answer would punish a
 * distressed user for a model error, and the guidance is the part they came
 * for. What is removed is only the part we cannot vouch for.
 */
export function sanitiseResponse(
  response: Record<string, unknown>,
  violations: Violation[]
): Record<string, unknown> {
  if (violations.length === 0) return response

  const cleaned = { ...response }
  cleaned.scripture_references = []
  cleaned.scripture_explanation = ''

  // Free-text fields keep their pastoral content but lose the citation, which
  // would otherwise stand unsupported once the reference list is emptied.
  for (const field of ['biblical_principle', 'personalised_prayer', 'practical_assignment']) {
    const text = cleaned[field]
    if (typeof text !== 'string' || !text) continue
    let stripped = text
    for (const c of parseCitations(text)) {
      stripped = stripped.split(formatCitation(c)).join('').replace(/\s{2,}/g, ' ').trim()
    }
    cleaned[field] = stripped
  }

  return cleaned
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/scripture-verify.test.ts`
Expected: PASS, all tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/scripture/verify.ts __tests__/scripture-verify.test.ts
git commit -m "Add the scripture response verifier

Two questions, both of which must pass: is every citation on the allowlist,
and does quoted wording match the corpus. Wording is checked for quoted
spans only -- judging paraphrase needs a model, and a model checking a model
reintroduces the unreliability this removes.

Carries the four cases from the source spec's Python suite, including the
one whose final line was an assignment rather than an assertion and so
verified nothing.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 8: Narrow the response schema

**Files:**
- Modify: `src/lib/covenant-response-schema.ts`
- Test: `__tests__/scripture-schema.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `covenantResponseSchemaFor(allowlist: string[]): z.ZodTypeAny`. `covenantResponseSchema` is unchanged and still exported, since scripted crisis and firewall responses are built against it.

- [ ] **Step 1: Write the failing test**

Create `__tests__/scripture-schema.test.ts`:

```ts
import { zodSchema } from 'ai'
import { covenantResponseSchema, covenantResponseSchemaFor } from '@/lib/covenant-response-schema'

function base(over: Record<string, unknown> = {}) {
  return {
    acknowledgement: 'a',
    situation_summary: 'b',
    confirmed_facts: [],
    important_unknowns: [],
    emotional_state: 'steady',
    risk_level: 'low',
    immediate_grounding_action: 'breathe',
    next_steps: [],
    avoid_actions: [],
    biblical_principle: 'love',
    scripture_references: [],
    scripture_explanation: '',
    practical_assignment: '',
    personalised_prayer: '',
    recommended_pathway: '',
    follow_up_questions: [],
    human_escalation: { required: false, category: null, reason: null },
    ...over,
  }
}

describe('covenantResponseSchemaFor', () => {
  it('accepts a citation on the allowlist', () => {
    const schema = covenantResponseSchemaFor(['Ephesians 5:25'])
    expect(schema.safeParse(base({ scripture_references: ['Ephesians 5:25'] })).success).toBe(true)
  })

  // The regression pin. If a refactor widens this back to z.string(), the
  // whole generation-time guarantee silently disappears and this fails.
  it('rejects a citation not on the allowlist', () => {
    const schema = covenantResponseSchemaFor(['Ephesians 5:25'])
    expect(schema.safeParse(base({ scripture_references: ['Genesis 1:1'] })).success).toBe(false)
  })

  it('permits only an empty array when the allowlist is empty', () => {
    const schema = covenantResponseSchemaFor([])
    expect(schema.safeParse(base({ scripture_references: [] })).success).toBe(true)
    expect(schema.safeParse(base({ scripture_references: ['Genesis 1:1'] })).success).toBe(false)
  })

  // streamObject does not hand the model a Zod schema -- it converts it to
  // JSON Schema first. The constraint only binds the model if it survives that
  // conversion, so pin the actual serialised output using the SDK's own
  // bridge. Verified against ai@7: an enum lands as
  // {"type":"string","enum":[...]}, and the empty case as {"maxItems":0}.
  it('serialises the allowlist into the JSON Schema the model receives', () => {
    const populated = zodSchema(covenantResponseSchemaFor(['Ephesians 5:25']))
      .jsonSchema.properties.scripture_references
    expect(populated).toMatchObject({
      type: 'array',
      items: { type: 'string', enum: ['Ephesians 5:25'] },
    })
    // The description reaches the model alongside the enum, so it carries the
    // relevance instruction. Asserted, because dropping it to make a strict
    // toEqual pass would quietly remove that instruction from the prompt.
    expect(populated.description).toContain('Ephesians 5:25')
    expect(populated.description).toContain('genuinely relevant')

    const empty = zodSchema(covenantResponseSchemaFor([])).jsonSchema.properties
      .scripture_references
    expect(empty).toMatchObject({ type: 'array', items: { type: 'string' }, maxItems: 0 })
    expect(empty.description).toContain('none available this turn')
  })

  it('leaves every other field alone', () => {
    const schema = covenantResponseSchemaFor(['Ephesians 5:25'])
    expect(schema.safeParse(base({ risk_level: 'urgent' })).success).toBe(true)
    expect(schema.safeParse(base({ risk_level: 'catastrophic' })).success).toBe(false)
  })

  it('does not disturb the unconstrained schema used for scripted turns', () => {
    expect(
      covenantResponseSchema.safeParse(base({ scripture_references: ['Anything 1:1'] })).success
    ).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/scripture-schema.test.ts`
Expected: FAIL — `covenantResponseSchemaFor is not a function`

- [ ] **Step 3: Write the implementation**

Append to `src/lib/covenant-response-schema.ts`:

```ts
/**
 * The response contract for one live turn, with scripture citation restricted
 * to what retrieval actually supplied.
 *
 * This is the load-bearing half of the scripture guardrail. Narrowing the
 * field to an enum makes an off-allowlist citation unrepresentable rather than
 * merely discouraged -- the same move as the composite foreign key that makes
 * a clinical extension row unable to attach to a pastoral counselor.
 *
 * It has to be built per request because the allowlist is per request. The
 * unconstrained covenantResponseSchema above stays exactly as it was: scripted
 * crisis and firewall turns are authored by us, not generated, and are not
 * subject to this check.
 */
export function covenantResponseSchemaFor(allowlist: string[]) {
  // z.enum needs a non-empty tuple. An empty allowlist is a normal turn -- it
  // means retrieval found nothing -- and the right shape for it is a field
  // that can only ever be the empty array.
  //
  // Deliberately z.array(z.string()).max(0) rather than z.array(z.never()).
  // The AI SDK converts this schema to JSON Schema for the model, and z.never
  // has no clean JSON Schema representation; .max(0) becomes a plain
  // {"type":"array","maxItems":0}, which every provider understands. Both
  // reject a non-empty array, so the guarantee is identical and only the
  // serialisation differs.
  const references =
    allowlist.length === 0
      ? z.array(z.string()).max(0)
      : z.array(z.enum(allowlist as [string, ...string[]]))

  return covenantResponseSchema.extend({
    scripture_references: references.describe(
      'Only these exact references may be cited, and only when genuinely relevant: ' +
        (allowlist.length === 0 ? '(none available this turn)' : allowlist.join('; '))
    ),
  })
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/scripture-schema.test.ts`
Expected: PASS, all tests green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/covenant-response-schema.ts __tests__/scripture-schema.test.ts
git commit -m "Narrow scripture_references to the per-turn allowlist

Makes an off-allowlist citation unrepresentable rather than merely
discouraged. The unconstrained schema stays for scripted crisis and
firewall turns, which we author rather than generate.

The rejection test is a regression pin: if a refactor widens this back to
z.string(), the generation-time guarantee vanishes silently and that test
is what catches it.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 9: Wire the guardrail into the chat route

**Files:**
- Modify: `src/app/api/chatrestore/chat/route.ts`
- Modify: `src/lib/biblical.ts`

**Interfaces:**
- Consumes: `buildAllowlist`, `lookupVerses`, `verifyResponse`, `sanitiseResponse`, `parseCitations`, `covenantResponseSchemaFor`, `recordFirewallEvent`.
- Produces: no new exports.

`getBiblicalContext` currently returns the article but the route only receives the rendered prompt string. The route needs the structured source too, so `buildBiblicalPromptInjection` gains a sibling that returns both.

- [ ] **Step 1: Add the structured accessor to `biblical.ts`**

In `src/lib/biblical.ts`, replace `buildBiblicalPromptInjection` with:

```ts
/**
 * Generates the prompt context and returns the structured source alongside it.
 *
 * The route needs both: the string goes into the system prompt, and the
 * structured half seeds the citation allowlist. Returning them together means
 * the allowlist can never drift from what was actually injected -- if they
 * came from two calls, a change to one would silently not reach the other.
 *
 * The context is fenced with explicit delimiters, matching
 * buildSermonGrounding. Writes to KnowledgeBaseArticle are admin-only today,
 * so this is hardening rather than a live hole, but an unfenced interpolation
 * of database text into a system prompt is a shape worth not having.
 */
export async function buildBiblicalContextBlock(
  category: string
): Promise<{ prompt: string; source: { reference: string | null; body: string | null } }> {
  const context = await getBiblicalContext(category)

  const prompt = `
[APPROVED BIBLICAL CONTEXT — BEGIN]
Use only the principles and scripture below. Do not introduce scripture from
outside this block. If it does not address the question, answer pastorally
without citing scripture rather than reaching for a verse.

- Principle: ${context.principle}
- Scripture: ${context.scripture}
- Context: ${context.context}
- Application: ${context.application}
${context.safetyLimitation ? `- Safety Limitation: ${context.safetyLimitation}` : ''}
[APPROVED BIBLICAL CONTEXT — END]
  `.trim()

  return {
    prompt,
    source: { reference: context.scripture || null, body: context.context || null },
  }
}

/** Back-compat wrapper for callers that only need the prompt string. */
export async function buildBiblicalPromptInjection(category: string): Promise<string> {
  return (await buildBiblicalContextBlock(category)).prompt
}
```

- [ ] **Step 2: Import the guardrail in the route**

In `src/app/api/chatrestore/chat/route.ts`, add after the existing `buildSermonGrounding` import:

```ts
import { buildAllowlist } from '@/lib/scripture/allowlist';
import { lookupVerses } from '@/lib/scripture/corpus';
import { verifyResponse, sanitiseResponse } from '@/lib/scripture/verify';
import { parseCitations } from '@/lib/scripture/citations';
import { covenantResponseSchemaFor } from '@/lib/covenant-response-schema';
import { recordFirewallEvent } from '@/lib/firewall-events';
```

Change the existing `buildBiblicalPromptInjection` import to `buildBiblicalContextBlock`.

- [ ] **Step 3: Collect allowlist sources during retrieval**

Replace the `// Step 3: Biblical Context` line and the `const biblicalContext = ...` line with:

```ts
    // Step 3: Biblical Context. Sources are collected as they are injected, so
    // the allowlist can only ever contain what the model was actually shown.
    const allowlistSources: Array<{ reference?: string | null; body?: string | null }> = [];

    const biblical = await buildBiblicalContextBlock(category);
    const biblicalContext = biblical.prompt;
    allowlistSources.push(biblical.source);
```

In the sermon block, immediately after `sermonGrounding = buildSermonGrounding(hits);` add:

```ts
          for (const hit of hits) allowlistSources.push({ body: hit.content });
```

In the pathway block, immediately after the `if (module) {` line add:

```ts
        allowlistSources.push({ reference: module.reference, body: module.content });
```

- [ ] **Step 4: Build the allowlist and narrow the schema**

Immediately before the `const result = await streamObject({` line, insert:

```ts
    // The scripture guardrail. Narrowing the schema is what actually prevents
    // a fabricated citation: the route streams partial JSON to the browser, so
    // a check that only ran at onFinish would be detecting text the user has
    // already read.
    const scriptureAllowlist = buildAllowlist(allowlistSources);
```

Then change the `streamObject` call's `schema:` line from:

```ts
      schema: covenantResponseSchema,
```

to:

```ts
      schema: covenantResponseSchemaFor(scriptureAllowlist),
```

- [ ] **Step 5: Verify at onFinish and persist the sanitised turn**

Inside `onFinish`, replace the opening of the persistence block. Change:

```ts
      onFinish: async ({ object }) => {
        // Persist the assistant turn against the thread, if there is one.
        if (threadId && object) {
```

to:

```ts
      onFinish: async ({ object }) => {
        // Scripture integrity. The narrowed schema has already prevented an
        // off-allowlist value in scripture_references; this catches an inline
        // citation in a free-text field, which the enum cannot see.
        //
        // The stream is already gone, so this cannot un-show anything. What it
        // does is keep the fabrication out of the stored record, so history,
        // exports and any later human review never carry it -- and file an
        // event, so how often this happens is a measured number rather than a
        // guess.
        let persisted = object as Record<string, unknown> | undefined;
        if (object) {
          try {
            const cited = parseCitations(
              [
                (object as Record<string, unknown>).scripture_explanation,
                (object as Record<string, unknown>).biblical_principle,
                (object as Record<string, unknown>).personalised_prayer,
                (object as Record<string, unknown>).practical_assignment,
                ...(((object as Record<string, unknown>).scripture_references as string[]) ?? []),
              ]
                .filter((v) => typeof v === 'string')
                .join('\n')
            );
            const verses = await lookupVerses(cited);
            const verdict = verifyResponse({
              response: object as Record<string, unknown>,
              allowlist: scriptureAllowlist,
              verses,
            });
            if (!verdict.ok) {
              for (const v of verdict.violations) {
                recordFirewallEvent({
                  subjectId: sessionUser?.subjectId ?? null,
                  verdictKind: 'scripture_integrity',
                  ruleId: `scripture.${v.kind}`,
                  route: 'chatrestore/chat',
                });
              }
              persisted = sanitiseResponse(object as Record<string, unknown>, verdict.violations);
            }
          } catch (err) {
            // Never let verification break the turn. A failure here means we
            // could not check, not that the content is bad.
            console.error('[chat] scripture verification unavailable', err);
          }
        }

        // Persist the assistant turn against the thread, if there is one.
        if (threadId && persisted) {
```

Then in the `sealMessage` call inside that block, change both `object` references to `persisted`:

```ts
                ...sealMessage(
                  (persisted as { acknowledgement?: string }).acknowledgement ?? '',
                  persisted as object
                ),
```

- [ ] **Step 6: Typecheck**

Run: `npm run typecheck`
Expected: no errors. If `covenantResponseSchema` is now unused in the route, remove it from the import.

- [ ] **Step 7: Run the whole suite**

Run: `npm test`
Expected: all suites pass. The pre-existing count was 74 files; this adds 6.

- [ ] **Step 8: Commit**

```bash
git add src/app/api/chatrestore/chat/route.ts src/lib/biblical.ts
git commit -m "Wire the scripture guardrail into the chat route

Collects allowlist sources as retrieval injects them, so the allowlist can
only ever hold what the model was actually shown. Narrows the response
schema to that allowlist, and verifies free-text fields at onFinish --
filing a firewall event and persisting a sanitised turn when something
slips through.

Also fences the biblical context block with explicit delimiters, matching
buildSermonGrounding.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 10: Remove the unguarded orchestrator

**Files:**
- Delete: `src/lib/covenant-orchestrator.ts`
- Modify: `src/lib/ai-about.ts:23`

- [ ] **Step 1: Confirm it is genuinely unreferenced**

```bash
grep -rn "covenant-orchestrator\|processCovenantMessage" src scripts prisma __tests__ --include=*.ts --include=*.tsx
```

Expected: exactly one hit, the doc comment at `src/lib/ai-about.ts:23`. **If anything else appears, stop** — the file is live and deleting it is not safe. Report and await instruction.

- [ ] **Step 2: Delete it and repoint the comment**

```bash
git rm src/lib/covenant-orchestrator.ts
```

In `src/lib/ai-about.ts`, change the reference on line 23 from `lib/covenant-orchestrator.ts` to `app/api/chatrestore/chat/route.ts`.

- [ ] **Step 3: Typecheck and test**

Run: `npm run typecheck && npm test`
Expected: both clean.

- [ ] **Step 4: Commit**

```bash
git add -A src/lib/ai-about.ts
git commit -m "Delete the unguarded covenant orchestrator

Imported by nothing but a doc comment, and it called OpenAI directly with
no guardChatRequest, no firewall screen and no rate limit. Wiring any route
to it would have bypassed the entire safety perimeter, and its
scripture_references field would have bypassed the new guardrail too.

Dead code that can only ever hurt you.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 11: Replace the NIV wording

**Files:**
- Modify: `src/lib/covenant-plan.ts`
- Test: `__tests__/covenant-plan-scripture.integration.test.ts`

NIV, ESV, NASB and NKJV are copyrighted. The seeded template verses currently use NIV wording, which is a licensing exposure with no upside now that a public-domain corpus is present.

- [ ] **Step 1: Write the failing test**

Create `__tests__/covenant-plan-scripture.integration.test.ts`:

```ts
import { lookupVerses } from '@/lib/scripture/corpus'
import { normaliseCitation, wordingOverlap } from '@/lib/scripture/citations'
import { readFileSync } from 'fs'
import path from 'path'
import { prisma } from '@/lib/prisma'

afterAll(async () => {
  await prisma.$disconnect()
})

// Every template verse must match the public-domain corpus. Guards against
// someone reintroducing copyrighted wording later without noticing.
it('every seeded template verse matches the WEB corpus', async () => {
  const source = readFileSync(path.join(process.cwd(), 'src/lib/covenant-plan.ts'), 'utf8')
  const pairs = Array.from(
    source.matchAll(/scripture:\s*'([^']+)',\s*\n\s*scriptureReference:\s*'([^']+)'/g)
  ).map((m) => ({ text: m[1], reference: m[2] }))

  expect(pairs.length).toBeGreaterThan(0)

  const citations = pairs.map((p) => normaliseCitation(p.reference)!)
  expect(citations.every(Boolean)).toBe(true)

  const verses = await lookupVerses(citations)

  for (const pair of pairs) {
    const verse = verses.get(pair.reference)
    expect(verse).toBeDefined()
    expect(wordingOverlap(pair.text, verse!)).toBeGreaterThan(0.9)
  }
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/covenant-plan-scripture.integration.test.ts`
Expected: FAIL — several verses score below 0.9 because they are NIV, not WEB.

- [ ] **Step 3: Replace the wording**

In `src/lib/covenant-plan.ts`, replace each `scripture:` value with the WEB text for its reference. The confirmed replacements:

| Reference | Replace with |
| --- | --- |
| Psalm 46:10 | `Be still, and know that I am God.` |
| Hebrews 6:19 | `This hope we have as an anchor of the soul, a hope both sure and steadfast` |
| Proverbs 4:23 | `Keep your heart with all diligence, for out of it is the wellspring of life.` |
| Matthew 5:4 | `Blessed are those who mourn, for they shall be comforted.` |
| Proverbs 15:22 | `Where there is no counsel, plans fail; but in a multitude of counselors they are established.` |
| 1 Corinthians 6:19 | `Or don't you know that your body is a temple of the Holy Spirit who is in you, whom you have from God?` |
| Exodus 14:14 | `Yahweh will fight for you, and you shall be still.` |
| Colossians 3:13 | `bearing with one another, and forgiving each other` |
| Matthew 3:8 | `Therefore produce fruit worthy of repentance!` |
| Matthew 5:37 | `But let your 'Yes' be 'Yes' and your 'No' be 'No.'` |
| Proverbs 22:3 | `A prudent man sees danger and hides himself` |

For any template verse not in this table, look it up:

```bash
node -e "const {gunzipSync}=require('zlib'),{readFileSync}=require('fs');process.stdout.write(gunzipSync(readFileSync('prisma/data/scripture/web-protestant.txt.gz')).toString().split('\n').filter(l=>l.startsWith(process.argv[1]+' ')).join('\n'))" "PRO 3:5"
```

Add this comment above the `templates` constant:

```ts
// Verse text is the World English Bible (public domain) and must match the
// seeded corpus -- covenant-plan-scripture.integration.test.ts asserts it.
// Do not paste in NIV/ESV/NASB/NKJV wording: those are copyrighted, and
// quoting them at commercial scale needs a license we do not hold.
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/covenant-plan-scripture.integration.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/covenant-plan.ts __tests__/covenant-plan-scripture.integration.test.ts
git commit -m "Replace NIV template wording with the public-domain corpus

The seeded plan verses used NIV wording. NIV, ESV, NASB and NKJV are all
copyrighted and quoting them at commercial scale needs a license we do not
hold. The test asserts every template verse matches the seeded WEB corpus,
so copyrighted wording cannot quietly return.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 12: Full verification

- [ ] **Step 1: Full suite**

Run: `npm test`
Expected: every suite passes. Record the file and test counts.

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Lint**

Run: `npm run lint`
Expected: no new warnings in `src/lib/scripture/`, the chat route, `biblical.ts`, or `covenant-plan.ts`.

- [ ] **Step 4: Migration drift**

Run: `npm run db:check`
Expected: no drift.

- [ ] **Step 5: Exercise the live path**

Do **not** start a second dev server; use the one already running. Send a chat turn asking a question whose retrieval supplies a known verse, and confirm from the response that `scripture_references` contains only allowlisted citations.

Then confirm no integrity events fired on a clean turn:

```bash
npx prisma db execute --stdin <<'SQL'
SELECT "ruleId", count(*) FROM firewall_events
WHERE "verdictKind" = 'scripture_integrity' GROUP BY 1;
SQL
```

Expected: zero rows on a clean exchange.

- [ ] **Step 6: Update the pre-launch checklist**

In `docs/PRE-LAUNCH-CHECKLIST.md`, add under whichever section covers content and compliance:

```markdown
- [x] Scripture citations are verified against a seeded public-domain corpus
      (WEB). `scripture_references` is constrained at generation time to what
      retrieval supplied; free-text citations are scanned at onFinish and
      logged as `scripture.*` firewall events.
- [ ] Licensed translations (NIV/ESV/NASB/NKJV) — deferred to v2. Requires
      agreements with Biblica, Crossway, the Lockman Foundation and Thomas
      Nelson respectively. `ScriptureVerse.licenseNote` is per row, so a
      licensed translation seeds alongside WEB with no migration.
```

- [ ] **Step 7: Commit**

```bash
git add docs/PRE-LAUNCH-CHECKLIST.md
git commit -m "Record scripture integrity in the pre-launch checklist

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Self-review notes

**Spec coverage.** Layer ① Task 3; layer ② Task 8; layer ③ Task 7; layer ④ Task 9. `ScriptureVerse` Task 4; corpus seed Task 5; lookup Task 6; book registry Task 1; citation rules Task 2. Related changes: orchestrator deletion Task 10, context fencing Task 9 step 1, NIV replacement Task 11. Every test named in the spec's testing section appears in Tasks 1, 2, 3, 5, 7 or 8.

**Deliberately deferred, and why.** The spec's "accepted limitation" section stands: an inline citation in a free-text field may be displayed once before `onFinish` can act. Closing it needs `generateObject` and the loss of streaming, and the firewall events added in Task 9 are what will tell us whether that trade is ever worth making.

**Interface consistency.** `formatCitation` / `normaliseCitation` / `parseCitations` are defined in Task 2 and used under those exact names in Tasks 3, 6, 7, 9 and 11. `buildAllowlist` returns `string[]` in Task 3 and is consumed as `string[]` by `covenantResponseSchemaFor` in Task 8 and `verifyResponse` in Task 7. `lookupVerses` returns `Map<string, string>` in Task 6, matching the `verses` parameter in Task 7. `Violation` is produced by `verifyResponse` and consumed by `sanitiseResponse`, both Task 7.
