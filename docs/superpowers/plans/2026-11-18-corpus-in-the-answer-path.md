# The contributed corpus in the answer path

Written 2026-11-18. The first of the four slices deferred from
`2026-11-14-knowledge-acquisition-network.md`, and the one that plan called
"the significant one". Reference: `docs/knowledge-acquisition.md`.

## The ask

Wire `searchKnowledge` and `recordAttribution` into ChatRestore's answer path,
so contributed material is actually quoted and credited. Until this shipped the
corpus was write-only: contributors could hand over their father's sermons and
watch them reach READY, and nothing would ever draw on them.

## The decision that gated it

The 14 November plan refused to make this one by itself:

> which denominations a given member's assistant may draw on is a product
> decision about whose teaching is offered to whom

Asked and answered: **the member chooses, and their congregation's fellowship
is the default.** Recorded in `member_corpus_preferences` and resolved in
`src/lib/knowledge/reach.ts` as

```
reach = (the church's fellowship, unless explicitly switched off)
      U (every fellowship the member explicitly switched on)
```

The two rejected options, and why:

**Church's fellowship only.** The narrowest reading of what contributors
granted, and the one I would have picked for safety alone. Rejected because it
leaves every member without a congregation -- every individual, every
ChatRestore app user -- with no semantic retrieval at all. That is the audience
the corpus was supposed to help most, and the gap an earlier plan had already
written down: for a member with no church, nothing in the retrieval path fires.

**One pooled corpus for everyone.** Simplest and widest. Rejected because a
congregation that contributed to the Churches of Christ library did not plainly
consent to being quoted at members of another tradition, and the grant terms
name one corpus by name. Shipping it would have needed the terms reworded
first, which means a version bump and re-consent from every contributor.

### Why the union, and why `enabled` is a column

A member who switches on a second library must not silently lose their
congregation's. Under "explicit rows win outright" they would, and the loss
would be invisible: no screen would say it, and the only symptom is their own
church's teaching quietly stopping.

And the OFF state has to persist. Under a presence-only design, "switch my
congregation's library off" and "delete the row holding it off" are the same
act, so the default hands it straight back on the next turn. Hence a boolean
column and an upsert rather than a create-or-delete.

## What was built

One table (`member_corpus_preferences`, keyed on the pseudonymous subject
token like everything else read during an AI turn), four libraries, one route,
one settings card, and eleven lines of change inside the chat route's existing
retrieval block.

| | |
|---|---|
| `lib/knowledge/reach.ts` | the decision, in one place |
| `lib/knowledge/grounding.ts` | the prompt block |
| `lib/knowledge/quoted.ts` | which passages the answer actually used |
| `api/knowledge/my-corpus` | a member's own choices |
| `components/knowledge/CorpusChoices.tsx` | mounted in the shared `AccountSettings`, so one mount reaches all four role dashboards |

### Decisions worth recording

**The library block is not the sermon block.** `buildSermonGrounding` says
"this member's OWN church's preaching" and may. This block may not: the
material came from another congregation, a university library or somebody's
family archive. Saying "your church" of it would be false, and saying nothing
would let the model imply it. So the block says, in terms, that the material is
NOT from their congregation and must never be described as it.

**The credit line is instructed word for word.** The grant stores
`attributionText`; the prompt passes it through verbatim and tells the model not
to shorten, paraphrase or re-order it. That wording is what the contributor
agreed to and what their report will show them. A paraphrased credit would make
the contributor's own report disagree with what a reader saw, which is a
quieter version of the thing this subsystem exists to prevent.

**Attribution is recorded from the final answer, after the scripture gate.**
The honest half of the slice, and the reason `quoted.ts` exists. Counting
retrieval would inflate every contributor's report: the grounding block tells
the model to ignore what is irrelevant, and most turns it does. So a use is
recorded only on evidence in the gated answer -- the credit line, or eight
consecutive words of the passage.

The detector **under-counts on purpose**. A model that paraphrases a passage
without crediting it leaves no evidence, and that use goes unrecorded. Under is
the right direction to be wrong in: a contributor who sees fewer uses than
really happened is disappointed, one who sees more has been told something
false about how their father's preaching is handled.

Recording *after* the gate matters for the same reason. If the verifier cut the
sentence that quoted a contributor, the contributor was not credited in front
of anybody, and a row saying they were is a lie they can read.

**One embedding, shared.** Both corpora use the same model and width, so the
query is encoded once and handed to both searches. The restructure needed care:
the embedding used to be computed inside `if (churchIds.length > 0)`, which
would have left every churchless member -- the audience this slice is for --
with no vector to search with.

**Retrieval stays inside the existing try/catch, and still after the safety
perimeter.** It is an enhancement. A member in distress must get an answer when
the corpus is empty, the embedding fails, or they chose no library; and a crisis
message must never be answered from a library passage before it is recognised
as a crisis.

## Tests

46 new, across four files, two against the real database.

- `knowledge-quoted.test.ts` -- 15. The under-count property: a passage the
  answer ignored, an incidental short overlap and a half-printed credit line
  all record nothing; a verbatim run or the full credit line records a use.
  Also that a quotation is found anywhere in a serialised turn object, since
  that is what the route passes.
- `knowledge-grounding.test.ts` -- 11. The two claims the block must never
  make and the one it must always make, asserted against the whitespace-
  collapsed text so a re-wrap cannot break them.
- `knowledge-reach.integration.test.ts` -- 13. The three properties of the
  decision: a churchless member is not excluded, a second library does not
  subtract the first, and OFF sticks. Plus an unaccepted invitation granting
  nothing, and a library switched off platform-side leaving reach.
- `knowledge-answer-attribution.integration.test.ts` -- 7. The whole loop:
  reach, retrieve, quote, credit, report. Including that the attribution row
  holds nothing identifying the member who asked -- asserted against the live
  row, not the schema -- and that a withdrawal leaves the answer path at once.

Two of my own test assumptions were wrong and the code was right: a short
passage quoted inside a longer sentence does count, and prose assertions have
to survive the block's hand-wrapping. Both tests were corrected rather than the
code.

## Still deferred

Document extraction, signed downloads, invitation email, an author-merge UI,
and the grant wording's legal review. The first three are queued next.

One new gap, worth naming because it is a consequence of this slice rather than
of the last: **the member-facing copy does not yet say which library a quoted
passage came from.** The model is told to credit the contributor, and the
credit line names them, but a member reading an answer cannot tell that the
quotation came from the wider fellowship rather than from their own pulpit
except by the wording of the credit. The prompt instructs that distinction; it
is not enforced in the UI. Worth a look once there is real traffic to read.
