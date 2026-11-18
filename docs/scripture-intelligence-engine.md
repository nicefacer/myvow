# MyVow Scripture Intelligence Engine (SIE)

`src/lib/sie/`

The Bible knowledge base as an independent module. The point is not to make
a model memorise scripture. It is to make any model consistently distinguish
what scripture actually says, what it means in context, and how that teaching
can responsibly help someone facing a real problem.

A model may know the Bible. It may not use what it knows until SIE has
answered.

## Why it is a module and not a prompt

Biblical competence is a property of MyVow, not of whichever model is serving
this month. Nothing under `src/lib/sie/` imports a provider SDK, the AI SDK,
or anything under `src/lib/ai`. Swapping Qwen for another model is a change
to the route that calls `resolve()` and to nothing inside the engine.

That is enforced by `__tests__/sie-boundary.test.ts`, which fails the build if
an import appears, rather than by intention.

## The eight responsibilities

| Responsibility | Where it lives |
| --- | --- |
| Scripture retrieval | `retrieval.ts`, `index.ts` (`resolve`) |
| Verse verification | `guard.ts` (`guardTurn`, `adjudicateFromMemory`) |
| Contextual interpretation | `PassageRecord.context`, rendered by `prompt.ts` |
| Topic classification | `topics.ts` (`classify`) |
| Biblical cross-referencing | `crossref.ts` |
| Counselling application | `PassageRecord.application` |
| Theological disagreement detection | `disagreements.ts` |
| Citation generation | `citation.ts` |

## What the engine does and does not own

It owns what a passage means, when it must not be used, which passages
qualify which, and which citations a turn may make.

It does **not** own verse text. That lives in the `scripture_verses` table,
seeded from `prisma/data/scripture/web-protestant.txt.gz`, and is fetched at
read time. A knowledge record carrying its own copy of the text would
eventually disagree with the verifier, and a member would be shown a verse
that failed its own check.

It does not own the crisis classifier, the safety perimeter, the prompt
firewall or the rate limiter. Those run **before** SIE is ever called, and
nothing here may be mistaken for them.

## The two doors

### `resolve(request)` -- retrieval and context

Member's words in; topics, passages with corpus text attached, contested
readings, safety limits, the permitted-citation allowlist and a
provider-agnostic context block out.

```ts
const sie = await resolve({ text: message, mode: 'INTEGRATED', tradition })
const prompt = buildPromptSection(sie, 'INTEGRATED')
```

Failure is silence, never improvisation. If the corpus cannot be read, or no
passage genuinely fits, the result has no passages, an empty allowlist, and a
block that tells the model plainly that nothing is citable this turn. A model
given no scripture and no explanation supplies its own; a model told the
engine found nothing does not.

### `adjudicateFromMemory({ reference, quotedText })` -- the guardrail

The model will reach for verses it was never given. Rather than pretend
otherwise, submit the verse and get a verdict first:

| Verdict | Meaning |
| --- | --- |
| `allow` | Exists, wording matches, SIE holds a knowledge record. |
| `allow_uncurated` | Exists, wording matches, no record. Quote it; do not build a counselling application on it. |
| `wording_mismatch` | Real verse, not its words. The corpus wording is returned so the caller can correct rather than drop. |
| `not_in_corpus` | No such verse. The commonest hallucination shape. |
| `unparseable` | Not a reference. |
| `unverifiable` | Corpus unreachable. Fails closed. |

Permission never arrives alone: an `allow` carries the contraindications and
the safety-resources flag with it, because permission without limits is how a
verse gets misused.

## The record shape

45 passages across 13 categories, each with verse identifiers, historical,
literary and immediate context, transliterated Greek or Hebrew where a word
genuinely carries weight the English loses, the counselling principle and
relevance, concrete interventions, clinical parallels, cross-references,
contested-reading links, contraindications, and attribution.

Records are TypeScript data rather than database rows, deliberately. They are
reviewed content with safety consequences, so a change to a contraindication
belongs in a diff under code review.

### Contraindications are the most important field

Scripture misapplied to someone in danger does not merely fail to help; it
supplies the words their abuser will use next. Every contraindication in the
corpus was written by asking one question: *if the person reading this is
being coerced, does this paragraph help them or help the person coercing
them?*

`validate.ts` enforces that every record has at least one, and that records
in the safety-critical topics -- separation, infidelity, intimacy,
forgiveness -- carry the safety-resources flag. This is a build-time rule, not
an authoring convention.

## Theological disagreement

SIE never adjudicates. An assistant that settles a contested interpretation
is quietly replacing a member's church, their pastor and their own
conscience, with no accountability and no knowledge of them.

So it reports that the disagreement exists, states each position fairly enough
that someone holding it would recognise their own, and refers the member to
people who actually know them. Eight entries, including divorce grounds,
headship and submission, conjugal duty, forgiveness and reconciliation, and
the sufficiency of scripture for psychological distress.

A church doctrinal profile may **add** its tradition's reading as a clearly
labelled position. It may never remove a position, alter the handling
instruction, or remove the referral. That asymmetry is structural --
`applyTradition` copies and appends, and there is no code path that removes --
because a prompt is a request and this is a rule.

Where safety is in question there is nothing to adjudicate. No reading of any
passage requires anyone to remain where they are being harmed, and the
handling instruction says so rather than presenting it as one view among
several.

## The three counselling modes

| Mode | Posture |
| --- | --- |
| `CLINICAL` | Evidence-based. Psychological assessment, intervention, emotional regulation, relationship research. No scripture unless asked. |
| `BIBLICAL` | Scripture-grounded. Principles, context, interpretation, pastoral guidance. |
| `INTEGRATED` | Combined, and the default. Evidence-based method alongside the biblical principles that genuinely bear, without forcing theology onto a clinical problem. |

Mode changes emphasis and never safety. Every mode carries the same safety
floor verbatim, `CLINICAL` included, because a member in clinical mode may
still raise forgiveness and the safeguard must not depend on a dropdown:

> Biblical forgiveness is never an obligation to tolerate violence, abandon
> personal boundaries, or reconcile without safety and accountability.
> Forgiveness, reconciliation, trust and consequences are four separate
> things, and one may never be used to settle another.

### These replaced NORMAL / PREPARATION / BOUNDARY / DECISION

The old four named what a member wanted doing in one turn. The three name
which body of knowledge the answer draws on, which is the more fundamental
choice and the one a member can meaningfully consent to.

Nothing was lost. Preparing for a hard conversation, holding a boundary and
working through a decision are now needs the assistant reads from the
conversation in every mode, and the instruction to do so is in all three
mode prompts. `resolveMode()` maps the four legacy values -- which a cached
client bundle still sends, and which older `ai_conversations` rows still hold
-- to `INTEGRATED`, so no thread breaks and no turn silently loses its safety
floor.

## Where it is wired

`src/app/api/chatrestore/chat/route.ts`, after the safety perimeter and the
prompt firewall, never before. SIE's allowlist is unioned with the
knowledge-base and sermon allowlists, and the turn verdict runs through
`guardTurn`.

The engine call is wrapped: a member in distress must still get an answer if
the engine or the corpus is unavailable. A failure yields no citable
scripture rather than unchecked scripture, which is the direction a guardrail
has to fail in.

## Tests

| File | What it protects |
| --- | --- |
| `sie-records.test.ts` | Record integrity, cross-reference resolution, contraindications on the passages most often misused |
| `sie-engine.test.ts` | Classification, ranking, mode resolution, the empty and failed-corpus paths, tradition additivity, fence stripping |
| `sie-guard.test.ts` | Invented verses, misremembered wording, unreadable corpus, uncurated verses |
| `sie-boundary.test.ts` | No model SDK anywhere in the engine; client mode lists agree with the engine's |
| `sie-corpus.test.ts` | Every curated passage resolves against the committed corpus, including every verse of a range |

`npm run scripture:seed` repeats the corpus check against the live table and
reports any curated record whose verse was not seeded.

## Extending the knowledge base

1. Add the record to the relevant file in `src/lib/sie/records/`.
2. Use the canonical book name `resolveBook()` returns (`Psalms`, not
   `Psalm`; `Song of Solomon`).
3. Write the contraindications first. If you cannot think of a way the
   passage could be misused against someone, you do not yet know the passage
   well enough to curate it.
4. Cross-reference the passage that qualifies it, not only the ones that
   agree with it.
5. Run `npx jest __tests__/sie-records.test.ts __tests__/sie-corpus.test.ts`.

Plain ASCII only, per repository convention. Greek and Hebrew transliterated.
