# rag_prototype

> **This is not MyVow's RAG system.** It is a standalone Python prototype that
> nothing in the product calls. It was called `rag_backend` until 2026-11-14,
> and that name kept suggesting it was the retrieval backend the app runs on.
> It is not, and never has been.
>
> **MyVow's actual RAG lives in TypeScript**, inside the Next.js app:
>
> | Stage | Where |
> | --- | --- |
> | Ingestion, transcription, chunking | `src/lib/sermons/ingest.ts`, `jobs.ts`, `chunking.ts` |
> | Embedding | `src/lib/sermons/ai.ts`, `embedding-config.ts` (`bge-small-en-v1.5`, 384 dim) |
> | Vector store | `sermon_chunks.embedding`, pgvector, in the app's own PostgreSQL |
> | Retrieval | `src/lib/sermons/search.ts` (`searchSermons`, per-tenant filtered) |
> | Grounding | `src/lib/sermons/grounding.ts` |
> | Scripture verification | `src/lib/scripture/` -- **authoritative** |
> | Answer path | `src/app/api/chatrestore/chat/route.ts` |
>
> `docs/superpowers/plans/2026-11-14-multi-tradition-knowledge-platform.md`
> plans that subsystem's next phases. Section 0 of it records why the product
> keeps retrieval in TypeScript on pgvector rather than moving it here.

A standalone FastAPI service that answers a marriage-counseling question with
advice grounded in retrieved Bible verses, and refuses to return any verse it
cannot check against its own verse table.

## Status: not wired into MyVow

Nothing in the MyVow app calls this service. The product's scripture guardrail
is the TypeScript one in `src/lib/scripture/` (`quotes.ts`, `citations.ts`,
`books.ts`, `verify.ts`), and **that guardrail is authoritative**. Where this
service and the TypeScript disagree, the TypeScript is right and this service
is the one to fix.

This code is kept correct and contained so that, if anyone runs it, it cannot
show a member a fabricated or altered verse, send their words to a provider
nobody chose, or change the app's database.

## What it would take to wire it responsibly

Do not wire it in merely because it exists. MyVow's rule is to use Python only
where Python is genuinely needed, and the app already does retrieval,
generation and verification in TypeScript. If there is ever a real reason:

1. **Provider terms.** The LLM provider must be under a signed BAA and contract
   terms that forbid training on submitted text. The sealed AI-companion
   disclosure promises members their conversations are not used to train
   models. Only then set `RAG_LLM_DATA_TERMS_CONFIRMED=true`.
2. **Same verdicts as the app.** The quote checker and the citation scanner
   are held to the TypeScript by a shared case table,
   `__tests__/fixtures/scripture-quote-conformance.json`, run by Jest
   (`__tests__/scripture-quote-conformance.test.ts`) and by pytest
   (`tests/test_conformance.py`). Any rule change must land in both and keep
   both green. The table covers `quoteMatchesVerse`, `extractQuotes`,
   `scanCitations` and `normaliseCitation`; it does not cover `verify.ts`'s
   sanitising or the sermon scan, which have no port here.
3. **Same corpus.** Load the full World English Bible from
   `prisma/data/scripture/web-protestant.txt.gz` into this service's own
   database. It currently seeds only eight verses.
4. **Same safety layer.** The app's crisis detection, consent gating,
   pseudonymity and audit logging do not exist here. A caller must apply them
   before and after this service, or this service must not be reachable by
   members.
5. **Network.** Keep it on `127.0.0.1` or a private network behind the app,
   with its API key held only by the app's server.
6. **Review** the advice safety screen (below) with the clinical and pastoral
   leads; it is a narrow screen, not a moderation model.

## Configuration

Every variable is read from the environment with the `RAG_` prefix. There is
no `.env` loading, and the app's `DATABASE_URL` and `OPENAI_API_KEY` are never
read. A missing or unsafe value stops the service at startup with a message
naming the variable.

| Variable | Required | Meaning |
| --- | --- | --- |
| `RAG_LLM_PROVIDER` | yes | A name for the provider, used in logs. There is no default provider. |
| `RAG_LLM_BASE_URL` | yes | OpenAI-compatible endpoint. Must be `https`, or `http` only for `localhost`/`127.0.0.1`/`::1`. No credentials, query string or fragment in the URL. |
| `RAG_LLM_MODEL` | yes | Model name at that endpoint. |
| `RAG_LLM_API_KEY` | yes | Key for that endpoint. |
| `RAG_LLM_DATA_TERMS_CONFIRMED` | yes, `true` | Operator's statement that the provider is under a BAA and no-training terms. Anything else refuses to start. |
| `RAG_DATABASE_URL` | yes | This service's own database. Must not point at the app's `DATABASE_URL` database, compared by engine, host, port and database name, so a different spelling of the same database (other credentials, `127.0.0.1` for `localhost`, `postgres://`, extra parameters) is refused too. |
| `RAG_API_KEY` | yes | At least 32 characters and 10 different characters (a generated secret, not a typed placeholder), and not the same secret as any outbound key. Callers send it in the `X-API-Key` header. |
| `RAG_HOST` | no | Bind address. Default `127.0.0.1`. |
| `RAG_PORT` | no | Default `8000`. |
| `RAG_PINECONE_API_KEY`, `RAG_PINECONE_INDEX_NAME` | both or neither | Vector index for verse retrieval. Without it, answers are grounded in the seeded verses only. |
| `RAG_SERMON_DATABASE_URL` | with the next two | Connection to the app's sermon tables. Use a read-only database role. Must differ from `RAG_DATABASE_URL`. |
| `RAG_SERMON_EMBEDDING_API_KEY` | with the above | OpenAI key for `text-embedding-3-small`, the model the app embeds sermons with. |
| `RAG_SERMON_EMBEDDING_DATA_TERMS_CONFIRMED` | `true` to enable | The member's message is sent for embedding; the same BAA and no-training condition applies. |
| `RAG_MAX_RETRIES` | no | Model retries after a failed scripture check. Default 2, at most 5. |

## Running

```
cd rag_prototype
py -3.13 -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
# set the RAG_ variables above, then:
.venv/Scripts/python main.py
```

Startup creates the `verses` table in `RAG_DATABASE_URL` if it is absent and
seeds eight World English Bible verses, replacing any stored row whose text
differs from the corpus. Nothing touches a database at import.

`POST /api/v1/counsel` with `{"query": "..."}` and the `X-API-Key` header
returns `advice`, `verses` (canonical citations) and `quotes`: for each verse,
the quoted words and the verse text as stored, so a caller can show the checked
corpus text. Interactive API docs are disabled.

## Tests

```
cd rag_prototype
.venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m pytest -q
```

The LLM, Pinecone and the embedding model are replaced in every test; the
embedding model is never downloaded. One test reads
`prisma/data/scripture/web-protestant.txt.gz` to confirm every seeded verse is
the exact corpus text, and `tests/test_conformance.py` checks the shared case
table's verses against the same file.

`tests/test_coupon_engine.py` does not test this service. It runs coupon
scenarios through the app's discount engine (`src/lib/pricing/discounts.ts`),
compiled with the repository's esbuild and run by node, and is skipped where
the repository's `node_modules` are absent. The engine's own tests are in
`__tests__/pricing-discounts.test.ts`.

## Guardrails

Each of these is covered by the tests named beside it.

1. **Inbound auth** (`main.py`, `test_api.py`, `test_config.py`): `X-API-Key`
   compared in constant time; a generated key required; bound to 127.0.0.1;
   API docs off.
2. **Provider configuration** (`core/config.py`, `test_config.py`): no default
   provider; https or local http only; no secrets in the URL; data terms
   confirmed; `RAG_` variables only.
3. **Database isolation** (`core/config.py`, `services/db.py`): own database,
   compared by identity with the app's and the sermon database; nothing at
   import.
4. **Input screening** (`services/guardrails.py`, `test_input_and_tone.py`):
   override phrasing and prompt-structure markup only, after normalisation;
   invisible characters stripped before the model; unknown request fields
   refused; bounded length.
5. **Retrieval grounding** (`services/retriever.py`): verse text only from the
   service's own table, canonical and non-empty; index text ignored; sermon
   reads read-only, time-limited and church-filtered.
6. **Structured output** (`core/models.py`): the reply is parsed into a
   bounded schema, never trusted as free text.
7. **Declared-citation validation** (`validate_scripture`): known, retrieved,
   stored as WEB, quote faithful, quote free of references, bounded count.
8. **Inline citation scanning** (`services/citations.py`): every reference in
   the advice must be a verified declared verse; unknown books refused.
9. **Faithful-excerpt check** (`services/quotes.py`): the `quotes.ts` rules,
   held to them by the conformance table.
10. **Retry with feedback** (`main.py`): fixed-text feedback, fresh each
    attempt, never the model's or the member's words; fails closed with
    crisis numbers.
11. **Advice safety screen** (`run_tone_check`): ten classes, fail closed;
    limits below.
12. **Logging hygiene**: exception types and failure codes only.

## What the scripture check does

For the verses the model declares: each must be a known citation, one that
retrieval supplied this turn, present in the verse table as WEB text, and each
quote must be a faithful excerpt (the same rules as `quotes.ts`: at least 0.9
in-order overlap, no inserted negation, no dropped negation within the quoted
stretch, and short quotes must appear word for word).

In the advice text: every chapter:verse reference is found and must be one of
the verified declared verses, a citation-shaped reference to an unknown book is
refused, and a quotation in the same sentence as a citation must be a faithful
excerpt of that verse.

A failed check is sent back to the model (naming citations only, never the
member's words) and retried; if it still fails, the member is told to reach a
human and given crisis numbers. Nothing unchecked is returned.

The quote rules are the ones in `quotes.ts`, and reach the same verdict on
every case in the shared table: nine apostrophe forms treated as one
(U+0027, U+0060, U+00B4, U+02BC, U+2018, U+2019, U+201B, U+2032, U+FF07);
negations judged by position, so a second "not" in a verse that already has
one, or one of two "doesn't"s deleted, is caught; single-quoted quotations
may contain an apostrophe; a word-for-word run of the verse is accepted
outright. A declared quote may not itself contain a reference.

Retry feedback is fixed text. It names a canonical citation this service
produced, or an entry number, and never repeats anything the model wrote:
reading the model's own words back to it under the verifier's heading would
give unverified text the authority of the system prompt. It never contains the
member's words either, and the log records only the failure code.

## Canon: the Python scanner knows only the Protestant 66

The TypeScript resolves a book within a canon
(`resolveBook(name, canon)` in `src/lib/scripture/books.ts`), so a Catholic or
Orthodox library resolves Sirach, Tobit, 1 Maccabees and the rest, and
distinguishes "not in this canon" from "no such book". This service does not:
`services/citations.py` carries one list, the 66 books, and treats everything
else as unknown.

That is a deliberate gap, not drift. The shared case table in
`__tests__/fixtures/scripture-quote-conformance.json` holds only cases both
sides can answer, so the two still agree on every case it contains. A case
that depends on canon selection belongs in the TypeScript suite, or in the
table marked `tsOnly` with this runner skipping it -- not silently added where
the Python would fail for a reason nobody recorded.

The practical consequence, if this service were ever wired in: it would refuse
a deuterocanonical citation as an unknown book. For a Protestant library that
is the right answer; for any other it is the bug Phase B of
`docs/superpowers/plans/2026-11-14-multi-tradition-knowledge-platform.md`
exists to remove, and it is one more reason the TypeScript is authoritative.

## What the Python scanner does not cover

- **Only `chapter:verse` references.** A chapter alone ("Ephesians 5",
  "Psalm 23"), a period separator ("Eph 5.25"), a verse written in words
  ("chapter five, verse twenty-five") or a bare book name is not seen, so a
  quotation attributed that way is not checked.
- **Quotations with no citation in their sentence** are treated as asides and
  not checked, as in `verify.ts`. So are quotations in a different sentence
  from their citation.
- **Cross-chapter ranges** ("5:22-6:4") are read as their first verse only.
- **Book names outside the 66-book Protestant canon**, other languages, and
  book names spelled in ways `books.ts` does not list, are not resolved; a
  capitalised one before `chapter:verse` is refused, a lowercase one is missed.
- **Paraphrase without quotation marks.** Advice that restates a verse in its
  own words, without quotation marks, is not compared with the verse.
- **A quote that begins just after a negation** is accepted when the rest is
  word for word ("behave itself inappropriately, ..." from 1 Corinthians
  13:5, whose opening "doesn't" is left off). Only the stretch a quote covers
  is judged. The TypeScript behaves the same way; the conformance table
  records it as a known limit so a fix lands in both at once.
- **Retrieved sermon text is not checked**, and the pastor's-words exemption in
  `verify.ts` does not exist here.

## The advice safety screen: its limits

`run_tone_check` is a deterministic pattern screen for ten classes of advice
that must never reach a member: encouragement toward self-harm; keeping
someone in abuse or discouraging them from seeking help; blaming the person
harmed; directives about divorce; retaliation, threats or weapons; medication
directives; discouraging counseling or medical care; isolating someone from
family, friends or a pastor; coercive control of money, phone or movement; and
sex presented as owed. Text is normalised first (compatibility characters
folded, invisible characters removed, every apostrophe form made one), so
simple obfuscation does not slip past. It matches phrasings; it does not
understand meaning.

- A harmful answer worded in a way the patterns do not anticipate **will
  pass**: paraphrase, euphemism, sarcasm, implication, harm spread across
  several sentences, harm by omission (an answer to someone describing
  violence that never mentions safety), and anything not in English. It is
  not a substitute for a moderation model or human review.
- It **fails closed**: any match, or empty advice, rejects the whole answer, so
  some safe answers are refused too -- for example one that quotes a harmful
  phrase in order to reject it, or a crisis reply that says "if you want to
  hurt yourself". The member is then pointed to a human and to crisis lines.
- Some patterns also occur, negated, in good advice ("you should never have to
  endure abuse"). Those stand down only when a negation comes earlier in the
  same clause; a negation in another clause does not excuse them.
- The input screen catches explicit attempts to override the model's
  instructions, prompt-structure tags and chat-template tokens, after the same
  normalisation. It is written never to fire on ordinary marriage language:
  "ignore the previous instructions from the counselor", "forget all the rules
  we agreed on", and reported speech ("he told me to forget your rules") all
  pass. When it does fire, the message accuses no one and gives crisis
  numbers. It does not detect crisis or abuse disclosures; the app's own
  safety layer does that.
