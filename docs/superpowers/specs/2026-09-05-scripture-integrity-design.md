# Scripture Integrity — Design

Date: 2026-09-05
Status: Approved for planning
Slice: 1 of 5 (see "Queued slices" at the end)

## Problem

`streamObject` in `src/app/api/chatrestore/chat/route.ts` generates against
`covenantResponseSchema`, in which `scripture_references` is
`z.array(z.string())` — unconstrained free text — at `temperature: 0.7`.

The system prompt asks the model not to invent scripture
(`src/lib/biblical.ts`, `buildBiblicalPromptInjection`). Nothing verifies that
it complied. Every other guardrail in this codebase is deterministic and
server-side; this one is a polite request to a language model.

The failure this permits: ChatRestore attributes a sentence to a real chapter
and verse that does not say it, to a Christian woman in marital crisis who has
no reason to doubt it. That is the product's core promise inverted, and it is
reachable today on the live route.

Two adjacent defects are in scope because they sit on the same path:

1. `src/lib/covenant-orchestrator.ts` is imported by nothing but a doc comment
   in `src/lib/ai-about.ts:23`. It calls OpenAI directly with no
   `guardChatRequest`, no firewall screen, and no rate limit. Wiring any route
   to it bypasses the entire safety perimeter.
2. `buildBiblicalPromptInjection` and the pathway block in the chat route
   interpolate database text into the system prompt without delimiters.
   `buildSermonGrounding` already fences its injected content; these two do
   not. Writes are admin-only today, so this is hardening rather than a live
   hole.

A licensing defect is also in scope: the seeded verses in
`src/lib/covenant-plan.ts` use NIV wording ("guard your heart, for everything
you do flows from it"; "Plans fail for lack of counsel"). NIV, ESV, NASB and
NKJV are all copyrighted. Commercial quotation at scale requires a license.

## Non-goals

- Training or fine-tuning a model on scripture. This is retrieval. A retrieved
  verse is verifiable against a corpus; a trained-in one is not, which is the
  entire point of the exercise.
- Licensing NIV/ESV/NASB/NKJV. Deferred to v2 per the product decision; the
  schema carries per-translation license metadata so they can be added later
  without a migration.
- Changing the safety classifier. `src/lib/safety/matcher.ts` and
  `classifier.ts` are stronger than anything proposed and are not touched.

## Architecture

Four layers on the existing chat path. Layers ① through ④ are new work;
retrieval and the safety guard already exist and are unchanged.

```
[user turn]
  → guardChatRequest                              (exists — safety, firewall, rate limit)
  → retrieval: biblical ctx, pathway, sermons     (exists)
  → ① buildAllowlist(retrieved sources)           (new, pure)
  → ② streamObject, schema narrowed to allowlist  (new)
  → ③ onFinish: scan free-text fields             (new, pure)
  → ④ violation → integrity event, strip verse    (new)
```

Layer ② is load-bearing. `scripture_references` is narrowed at request time
from `z.array(z.string())` to `z.array(z.enum([...allowlist]))`, making an
off-allowlist citation unrepresentable rather than merely discouraged. This is
the same move as the composite foreign key that makes a `ClinicalExtension`
row structurally unable to attach to a pastoral counselor.

Layer ③ exists because `scripture_explanation`, `biblical_principle`,
`personalised_prayer` and `practical_assignment` remain free text and can carry
an inline citation the enum never sees.

Post-hoc verification alone was rejected: `streamObject` streams partials to
the browser, so an `onFinish` check detects a fabricated verse the user has
already read. Layer ③ is a net, not the wall.

## Components

| Path | Responsibility | Purity |
| --- | --- | --- |
| `src/lib/scripture/books.ts` | Canonical book names, eBible code map, accepted abbreviations | Pure |
| `src/lib/scripture/citations.ts` | `parseCitations`, `normaliseCitation`, `verifyCitations` | Pure |
| `src/lib/scripture/allowlist.ts` | Assemble permitted citations from this turn's retrieval | Pure |
| `src/lib/scripture/corpus.ts` | Resolve citation to canonical verse text; wording comparison | DB |
| `scripts/seed-scripture.ts` | Ingest a WEB corpus file into `ScriptureVerse` | Script |
| `prisma/schema.prisma` | `ScriptureVerse` model + migration | Schema |

The three pure modules follow the discipline established by
`src/lib/safety/matcher.ts`: no database, no network, no clock, every branch
reachable from a unit test. An untestable boundary is not a boundary.

### `ScriptureVerse`

```prisma
model ScriptureVerse {
  id          String @id @default(uuid()) @db.Uuid
  translation String @db.VarChar(16)   // 'WEB'
  book        String @db.VarChar(32)   // canonical, e.g. '1 Corinthians'
  chapter     Int
  verse       Int
  text        String
  /// Attribution and license terms for this translation, carried per row so a
  /// licensed translation can be added later without a migration.
  licenseNote String @db.VarChar(255)

  @@unique([translation, book, chapter, verse])
  @@index([translation, book, chapter])
  @@map("scripture_verses")
}
```

The migration is authored with `prisma migrate diff` + `prisma migrate deploy`;
`prisma migrate dev` fails non-interactively in this environment. The dev
server must be stopped before `prisma generate`.

## Data flow

`buildAllowlist` takes only what was **actually injected this turn**:

- `biblicalContext.reference`, plus any `Book C:V` parsed from its body
- the pathway module's `reference` and body, when a pathway is active
- citations appearing in sermon hits returned by `searchSermons`

Nothing else. In particular, the allowlist is never derived from the model's
own output or from the user's message — either would let the thing being
checked choose the check.

Verification asks two questions, and both must pass:

1. **Is the reference permitted?** The normalised citation must appear in the
   allowlist. Catches a citation invented wholesale.
2. **Does the quoted wording match?** This check applies to *quoted spans
   only* — text inside quotation marks adjacent to a citation. The span is
   normalised (lowercased, punctuation stripped, whitespace collapsed) and
   compared to the corpus verse by token-overlap ratio; below the threshold,
   the citation fails. Unquoted paraphrase is deliberately **not** wording-
   checked: judging whether a paraphrase is faithful requires a model, and
   putting a model in charge of checking a model reintroduces exactly the
   unreliability this design removes.

Paraphrase is therefore governed by check 1 alone. That is a real and accepted
residual: a response can paraphrase a permitted verse loosely and pass. It is
bounded by the allowlist — the model can only ever paraphrase something that
was actually retrieved for this turn — which is a far smaller surface than
today, where it can cite anything at all. The
`Ephesians 5:25 → "obey every strict financial command"` case from the source
suite is caught by check 1, because that citation is not in the injected
context.

Normalisation handles abbreviation and spacing variants (`1 Cor 13:4`,
`1Co 13:4`, `First Corinthians 13:4`) so a citation cannot evade the allowlist
by changing its spelling.

## Error handling

Three failure modes, each with a stated posture.

**Corpus unavailable.** Fail closed on citations — empty allowlist, no verse
cited — but the user still receives an answer. This mirrors the existing
sermon-grounding posture: an enhancement that fails must never deny a reply to
a person in distress.

**Violation detected at `onFinish`.** File an integrity event and persist the
turn with the offending scripture stripped, so conversation history, exports
and any later human review never carry the fabrication. The pastoral guidance
stands. Discarding the whole response would punish a distressed user for a
model error; a visible correction notice would surface internal machinery
mid-crisis. The violation is recorded for the safety metrics dashboard (queued
slice 5).

### Accepted limitation: the stream cannot be recalled

The route returns `result.toTextStreamResponse()`. Partial JSON reaches the
browser as it is generated, so an `onFinish` check cannot un-send text the user
has already seen. This is precisely why layer ② is the load-bearing one and
layer ③ is only a net.

The split in practice:

- `scripture_references` — the structured field the UI renders as citations —
  is **prevented** at generation time by the narrowed enum. This is the field
  that matters: it is what the interface presents to the user as a verse
  reference.
- An inline citation inside a free-text field is **detected, logged, and
  removed from the stored record**, but may have been displayed once.

Closing the second gap fully would mean buffering the whole response with
`generateObject` and verifying before the first byte reaches the client. That
trades away streaming, and in a product where a person in crisis is waiting for
a reply, perceived latency is itself a safety property. The trade is
deliberately not made here. Revisit if integrity events show free-text
fabrication occurring at a material rate — the events exist to answer exactly
that question with data rather than speculation.

The integrity event reuses the existing `FirewallEvent` table rather than
introducing one. It is the same question in the same form: a verdict about
content, carrying a `ruleId` and a `route`, storing no content. Rule ids are
namespaced `scripture.unlisted_citation` and `scripture.wording_mismatch`,
which means the existing `firewall_verdicts_by_rule` analytics query reports
them with no further work — the input the safety-metrics dashboard in queued
slice 5 needs.

**Empty allowlist.** Not an error. Retrieval legitimately returns nothing for
many turns. `scripture_references` is constrained to an empty array and the
model answers pastorally without citing. This case is explicitly tested.

## Corpus sourcing

The corpus is the World English Bible (WEB), 2020 stable text edition,
retrieved from its canonical publisher:

| | |
| --- | --- |
| Source | `https://ebible.org/Scriptures/eng-web_vpl.zip` |
| Archive SHA-256 | `2dee3ce71cd1e459bbad81c0195f0121690f5364c4b391c64282018106d60f53` |
| Format | Verse-per-line, `BOOKCODE C:V text` |
| Full archive | 38,058 verses (includes Apocrypha) |
| Seeded subset | 31,103 verses, 66-book Protestant canon |

WEB is explicitly public domain: "The World English Bible is in the Public
Domain. That means that it is not copyrighted." `World English Bible` is a
trademark of eBible.org, under one condition — altered text may not still be
called the World English Bible. The corpus is stored verbatim, so the condition
is met. That condition is also a second argument for this whole design: a
corpus quoted exactly cannot drift, where a model paraphrasing verses into new
wording would.

**The filtered corpus is committed to the repository**, gzipped, at 1.29MB
(4.3MB raw). This reverses the earlier "do not commit a 5MB blob" position: the
filtered, compressed file is a quarter of that size, and committing it makes
the seed deterministic, reproducible, and offline — CI never depends on
eBible.org remaining reachable. A `SOURCE.md` beside it records origin,
edition, retrieval date, checksum, and the full license statement.

The script validates before it writes: the file must parse, book codes must
resolve against `books.ts`, and chapter and verse numbers must be positive
integers. A malformed corpus fails the seed loudly rather than half-loading a
table that verification then treats as authoritative.

### Book codes are eBible's, not standard USFM

eBible's verse-per-line export uses its own three-letter codes, and several
differ from standard USFM: `JOH` (not `JHN`) for John, `MAR` (not `MRK`) for
Mark, `PHI` (not `PHP`) for Philippians, `SOL` (not `SNG`) for Song of Solomon,
`JOE` (not `JOL`) for Joel.

`books.ts` therefore maps eBible's codes explicitly. Assuming standard USFM
would silently fail to seed roughly a dozen books, and every citation to them
would then fail verification — a failure that looks like a working guardrail
while quietly refusing to cite the Gospel of John.

### Translation choice

WEB renders the divine name as "Yahweh" throughout the Old Testament, where
most English translations use "the LORD". This was weighed and accepted for the
MVP: it needs no disclaimer and no altered text, and the marriage-counselling
corpus draws mostly on Ephesians, Colossians, 1 Corinthians, Proverbs and the
Gospels, where the question does not arise. Revisited at v2 alongside the
NIV/ESV licensing conversation.

The corpus file is not committed. It is roughly 5MB, would live in git history
forever, and is reproducible from a documented source. Tests use a small
committed fixture instead, which also keeps them deterministic and fast.

`licenseNote` is populated per row at seed time, so attribution travels with
the text rather than living in a comment someone can forget to update.

## Related changes

- **Delete `src/lib/covenant-orchestrator.ts`.** Dead code and a standing
  perimeter bypass. Its sole referent is a doc comment in `ai-about.ts:23`,
  repointed to the live chat route.
- **Fence the injected context.** Give the biblical and pathway injections
  explicit delimiters, matching `buildSermonGrounding`.
- **Replace NIV wording in `covenant-plan.ts`** with WEB text and attribution,
  removing the copyright exposure.

## Testing

Jest, matching the conventions of the existing 74 suites (`maxWorkers: 1`).

Ported from the supplied Python suite, with its defect corrected —
`test_clean_path_processing` ended in `self.True = result["pass_validation"]`,
an assignment that asserts nothing:

- a fabricated citation is rejected
- a permitted citation on a clean path is accepted
- a real reference carrying fabricated wording is rejected
- a crisis turn still routes to the safety path, unchanged by this work

Added:

- near-miss references (`Eph 5:25` vs `Ephesians 5:2`) do not collide
- abbreviation and spacing variants normalise to the same citation
- empty allowlist yields an empty `scripture_references`, not a failure
- corpus-down degrades to no citations while still answering
- the narrowed schema rejects an off-allowlist citation (regression pin on
  layer ②, so a refactor cannot silently widen it back to `z.string()`)
- free-text fields carrying an inline citation are scanned (regression pin on
  layer ③)
- every one of the 66 Protestant book codes in the committed corpus resolves
  through `books.ts`, so the eBible-vs-USFM code divergence cannot silently
  drop a book
- the committed corpus matches its recorded SHA-256

## Queued slices

Built in order, without further prompting:

2. HIPAA Notice of Privacy Practices, scoped to the lanes where clinical data
   is handled, and a versioned BAA click-through at counselor registration.
3. On-Demand Pastors queue: counselor availability, live handoff queue, and an
   AI-drafted intake brief reusing the `triage-payload.ts` redaction boundary.
4. Church B2B aggregate metrics, extending the k-anonymity-suppressed analytics
   registry.
5. Admin business metrics: ARPU, churn, CAC:LTV, escalation rate, and safety
   filter false positives/negatives.

The Predictive Escalation Engine is assessed rather than assumed: the existing
`detectHelpSeeking` + `classifyConcern` path already routes users to the
marketplace deterministically. Any predictive layer must beat that on measured
false-positive rate before it ships, and is not committed to here.
