# rag_backend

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
2. **Same verdicts as the app.** Add a conformance test that runs the
   TypeScript `quoteMatchesVerse` and `scanCitations` and this service's ports
   over one shared case file, and fails on any disagreement. There is no such
   test today.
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
| `RAG_LLM_BASE_URL` | yes | OpenAI-compatible endpoint. Must be `https`, or `http` only for `localhost`/`127.0.0.1`/`::1`. |
| `RAG_LLM_MODEL` | yes | Model name at that endpoint. |
| `RAG_LLM_API_KEY` | yes | Key for that endpoint. |
| `RAG_LLM_DATA_TERMS_CONFIRMED` | yes, `true` | Operator's statement that the provider is under a BAA and no-training terms. Anything else refuses to start. |
| `RAG_DATABASE_URL` | yes | This service's own database. Must not equal the app's `DATABASE_URL`. |
| `RAG_API_KEY` | yes | At least 32 characters. Callers send it in the `X-API-Key` header. |
| `RAG_HOST` | no | Bind address. Default `127.0.0.1`. |
| `RAG_PORT` | no | Default `8000`. |
| `RAG_PINECONE_API_KEY`, `RAG_PINECONE_INDEX_NAME` | both or neither | Vector index for verse retrieval. Without it, answers are grounded in the seeded verses only. |
| `RAG_SERMON_DATABASE_URL` | with the next two | Connection to the app's sermon tables. Use a read-only database role. Must differ from `RAG_DATABASE_URL`. |
| `RAG_SERMON_EMBEDDING_API_KEY` | with the above | OpenAI key for `text-embedding-3-small`, the model the app embeds sermons with. |
| `RAG_SERMON_EMBEDDING_DATA_TERMS_CONFIRMED` | `true` to enable | The member's message is sent for embedding; the same BAA and no-training condition applies. |
| `RAG_MAX_RETRIES` | no | Model retries after a failed scripture check. Default 2, at most 5. |

## Running

```
cd rag_backend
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
cd rag_backend
.venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m pytest -q
```

The LLM, Pinecone and the embedding model are replaced in every test; the
embedding model is never downloaded. One test reads
`prisma/data/scripture/web-protestant.txt.gz` to confirm every seeded verse is
the exact corpus text.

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

One deliberate difference from `quotes.ts`: straight apostrophes are dropped
along with typographic ones before comparing, so a straight "don't" is the
negation token "dont". The TypeScript version keeps straight apostrophes as
separators, which splits "don't" into two tokens that are not negation words.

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
- **No conformance test** holds this port to the TypeScript scanner; they can
  drift.
- **Retrieved sermon text is not checked**, and the pastor's-words exemption in
  `verify.ts` does not exist here.

## The advice safety screen: its limits

`run_tone_check` is a deterministic pattern screen for six classes of advice
that must never reach a member: encouragement toward self-harm, keeping someone
in abuse or discouraging them from seeking help, directives to divorce,
retaliation or weapons, medication directives, and coercive control of money or
bodies. It matches phrasings; it does not understand meaning.

- A harmful answer worded in a way the patterns do not anticipate **will
  pass**. It is not a substitute for a moderation model or human review.
- It **fails closed**: any match, or empty advice, rejects the whole answer, so
  some safe answers are refused too (for example one that quotes a harmful
  phrase in order to reject it). The member is then pointed to a human and to
  crisis lines.
- The input screen only catches explicit attempts to override the model's
  instructions. Ordinary words are never screened, and it does not detect
  crisis or abuse disclosures; the app's own safety layer does that.
