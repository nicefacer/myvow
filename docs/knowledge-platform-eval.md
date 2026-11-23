# The knowledge platform's acceptance bar

The blueprint this platform grew from says a RAG system is not finished when it
answers, but when it answers *measurably*. That is right, and the honest
consequence is uncomfortable enough to state first.

## What cannot be measured from inside this repository

Recall needs a set of questions with known-good passages. **Nobody inside this
repository can author one.** A question set invented by whoever is building the
retrieval measures how well retrieval finds passages chosen by the person who
chose the questions. That number only ever goes up, and it means nothing.

So the bar has two halves, and they are treated differently on purpose.

## Half one: correctness gates

These are properties of the code. They need no question set, they are proved by
named test suites, and they **fail the build**.

| Gate | Proved by |
| --- | --- |
| Cross-owner leaks in the isolation suite: 0 | `sermon-search.integration`, `knowledge-citation-arm.integration`, `knowledge-access.integration` |
| Citations outside the owner's canon reaching a member: 0 | `scripture-canon-threading.integration`, `scripture-guardrail.integration` |
| Chunks surviving a withdrawn or expired grant: 0 | `knowledge-rights.integration` |
| Document attribution correct: 100% | `source-comparison`, `sermon-grounding` |
| Takedown propagation: 100% | `sermon-search.integration` |

The mapping lives in `CORRECTNESS_GATES` in `src/lib/knowledge/eval.ts`, and
`__tests__/knowledge-eval.test.ts` asserts every suite named there still exists.
That is deliberate: a gate enforced by "somebody keeps the isolation suite
around" is not enforced. Deleting the suite that proves a gate breaks the build
as loudly as breaking the property.

Each of those suites is leak-tested per retrieval arm, not only on the fused
result. A fused result that happens not to leak says nothing about whether one
of its three inputs did, because another arm's correct output hides it.

## Half two: quality targets

Measured on a question set authored by someone from the tradition being served.
Reported every run and reviewed. **They are not guarantees about anyone's
production corpus** — they describe how retrieval behaved on one library's
question set on one day.

| Metric | Gate |
| --- | ---: |
| Recall@10 | >= 90% |
| Citation correctness | >= 98% |
| Ingestion jobs succeeding | >= 98% |

Recall@5 and MRR are reported alongside these without a threshold: they are
diagnostic. A high Recall@10 with a low MRR means the right passage is being
found and buried, which is a ranking problem rather than a retrieval one, and
the two numbers together say which.

### Until a set exists, these read NOT MEASURED

Never "passing". `evaluateQualityGates` returns `not_measured` for a metric with
no data and for every metric when the set is marked `placeholder`, and the
harness prints that verbatim. A harness reporting "Recall@10: 100%" off three
invented questions would be worse than no harness, because it retires the
question.

## How the metrics are defined

The definitions are where evaluation numbers get quietly inflated, so each one
is spelled out and each has a test named for the inflation it prevents.

- **Recall@k** — of the passages that answer a question, the share retrieval
  found in its first k results, **averaged per question**. Pooling hits across
  questions would let one question with twelve answering passages outweigh
  eleven with one each. A question with no answering passage in the corpus is
  **excluded**, not scored 1.0, or a set of unanswerable questions would score
  perfectly.
- **MRR** — 1/(rank of the first answering passage), averaged. Unlike recall, a
  complete miss scores **0 rather than being excluded**: otherwise a system that
  answers two questions brilliantly and eight not at all reports the same MRR as
  one that answers all ten well.
- **Citation correctness** — of the citations answers made, the share the
  scripture verifier did not reject. Measured **over citations, not over
  answers**. An answer that cited nothing is not counted, because citing nothing
  is not a citation error and counting it as a success would let a system that
  never cites score 100%.
- **Attribution correctness** — of the sources answers attributed a position to,
  the share retrieval actually supplied. This is 100% by construction today: the
  response schema narrows attribution to an enum of the supplied sources, so an
  invented preacher cannot be generated. It is measured anyway, because
  "unrepresentable" is a claim about a schema that could be loosened in one
  line, and a number that is always 100% until the day it is not is exactly the
  number worth watching.
- **Rejected-citation rate** — the share of answers in which the verifier
  rejected at least one citation.

### One gap, stated rather than papered over

The plan called for an **unsupported-claim rate**. This harness does not compute
one. An unsupported claim is a semantic judgement — a sentence asserting
something no retrieved passage supports — and deciding that needs a person or a
judging model, neither of which this harness has.

What is mechanically knowable is how often an answer tried to cite scripture the
corpus could not vouch for, which is one species of unsupported claim and the
one with a guardrail behind it. That is reported, under its own name
(`rejectedCitationRate`), so the number is not mistaken for the broader thing.
Closing the gap properly means a judged evaluation, and that is not pretended at
here.

## Authoring a set

One file per library, because questions are never pooled across libraries any
more than passages are.

```json
{
  "placeholder": false,
  "authoredBy": "Name, role",
  "tradition": "e.g. Roman Catholic, Churches of Christ, Reformed Baptist",
  "questions": [
    {
      "id": "q001",
      "ownerId": "<the library's knowledge owner id>",
      "question": "What has this church taught about forgiving a spouse who has not apologised?",
      "relevantChunkIds": ["<chunk id>", "<chunk id>"]
    }
  ]
}
```

`authoredBy` and `tradition` are required, for the same reason `placeholder`
exists: the failure mode here is social rather than technical. An example set
gets run, produces numbers, and the numbers get quoted. A set that cannot say
who wrote it is not evaluation data.

At least 100 questions. Below that, one question moves Recall@10 by a full
percentage point and the gate becomes noise.

Chunk ids are found by searching the library and reading what comes back —
`relevantChunkIds` is a judgement about which passages genuinely answer the
question, which is exactly the judgement that has to come from someone inside
the tradition.

## Running it

```bash
npx ts-node --project scripts/tsconfig.json scripts/rag-eval.ts --set path/to/set.json
```

It prints every metric, each quality gate as met / missed / not measured, and
exits non-zero only when a gate was actually **missed**. An unmeasured gate does
not fail the run, because there is nothing to have failed.

## A note on CI

The correctness gates run as part of the ordinary test suites, so they are
enforced wherever those run.

At the time of writing, this repository's GitHub Actions pipeline has never
completed a run — every attempt ends in `startup_failure`, which is an account
or billing condition rather than anything in the workflow file. Until that is
resolved, "enforced in CI" describes the configuration and not an observed fact,
and the suites have to be run locally. This paragraph should be deleted once a
run goes green.
