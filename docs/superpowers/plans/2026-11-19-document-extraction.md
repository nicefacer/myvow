# Document extraction

Written 2026-11-19. The second of the four slices deferred from
`2026-11-14-knowledge-acquisition-network.md`. The dependency decision it rests
on was made first, with evidence, in
`docs/superpowers/specs/2026-11-18-document-extraction-parser-choice.md`.

## The ask

PDF and DOCX were refused by the intake. A congregation's archive is largely
documents -- bulletins, class outlines, typed sermons, periodical scans -- so
refusing them turned away most of what the acquisition programme was going to
collect.

## What shipped

`pdfjs-dist@4.10.38` and `mammoth@1.13.0`, `src/lib/knowledge/extract.ts`
behind a `DocumentReaderPort`, the `EXTRACT` job implemented, documents
accepted by the intake route and the upload form, and
`npm run extract:verify`.

### The decision that shaped the module

**A document we cannot read is not a document we accept**, and the refusal is
NEEDS_CHANGES rather than FAILED.

A scanned bulletin is a valid PDF with no text layer. It parses *successfully*
and yields nothing. Accepting that would walk the resource to READY with an
empty body, zero passages and no retrievability -- looking to the contributor
exactly like material that had been accepted and indexed, and answering
nobody. It is the same shape of quiet dishonesty as counting retrievals as
attributions, which is why it got the same treatment: refuse, by name, with
something they can act on.

FAILED would have been the obvious status and is the wrong one. Its copy says
"something went wrong on our side; we can retry it; you do not need to upload
it again". For a photograph of a page every clause is false, and it would leave
a contributor waiting on a retry that cannot help. So `EXTRACTING` gained a
transition to `NEEDS_CHANGES`, which already means "waiting on the contributor,
with a note" and leads back to `SUBMITTED`.

The threshold is 200 alphanumeric characters rather than zero: a scan often
carries a page number or a watermark, and letters-and-digits rather than
characters means a page of layout dashes does not pass either.

### Why there is a port

`DocumentReaderPort` is the same seam as `SermonAiAdapter` and `BlobPort`, and
it earns its keep twice. pdfjs-dist 4.x is ESM-only and uses
`import.meta.url`, which Jest's CommonJS runtime cannot load at all -- so
without the seam none of the policy (the threshold, the error mapping, the
timeout) could be unit tested. It also keeps a 37 MB parser out of any process
that is not reading a document.

The real parsers are therefore verified by a script rather than by Jest.
`npm run extract:verify` drives them over real fixtures in plain Node, where a
dynamic import of ESM works, and asserts the six outcomes the spec was written
around. That matters beyond tidiness: if a future pdfjs started *throwing* for
a text-free PDF instead of returning empty text, a contributor would get "we
could not read this file" where they should get "this looks like a scan", and
no unit test would notice.

### Decisions worth recording

**Validation is by bytes, not by declared type**, as with audio. A `.docx` is a
zip, so the signature alone cannot distinguish it from any other zip; the
member names are what decide. Handing an arbitrary archive to a document
parser is how a zip bomb gets read.

**Readability is decided in the job, not the request.** A scan passes upload
validation and is refused later by the parser. Parsing a 400-page document
inside an HTTP request would time out the contributor's browser, and the
refusal has to be an explanation rather than a timeout.

**`--omit=optional` was considered and rejected.** The spec recommended it to
drop 33 MB of `@napi-rs/canvas` platform binaries that text extraction does not
need. Checking before applying it showed it would also drop sharp's
`@img/sharp-*` platform packages and break Next's image optimisation. The
binaries stay in the builder stage only: the runner copies the standalone
output rather than node_modules, so they do not ship.

**pdfjs is in `serverExternalPackages` and traced explicitly.** It is reached
by a dynamic import of a deep path, which Next's tracing does not follow, so
without the `outputFileTracingIncludes` entry the standalone output would ship
without the parser and every EXTRACT job would fail at require time in
production and nowhere else. `standard_fonts` is traced for the same reason --
the parser is handed that directory as a runtime path, so nothing imports it.

## Two of my own mistakes, since both cost real time

**The spec's `--omit=optional` recommendation was wrong**, and would have
broken image optimisation. Caught by checking what else uses optional
dependencies before applying my own advice.

**A hand-built fixture put a whole paragraph in one `Tj` operator**, and pdfjs
silently truncated 318 characters to 99 -- which looks exactly like the scan
case from the outside. Real PDF writers emit one `Tj` per line; a fixture built
that way extracts completely. I spent a while suspecting the parser, the font
data and the threshold before suspecting the fixture. Recorded in the spec.

`tidyExtractedText` also had a real bug the tests caught: a `\s*\n\s*` pass
collapsed every blank line before the paragraph rule could see one, so every
document's paragraphs were being flattened. `\s` matches newlines; the pass
has to be horizontal whitespace only.

## Tests

32 in `__tests__/knowledge-extract.test.ts` plus 6 real-parser cases in
`npm run extract:verify`.

The unit tests cover the policy through a fake reader: the threshold (including
a scan carrying only a page number, and a page of dashes), the mapping of
pdfjs's three "cannot read your file" exceptions to UNREADABLE apart from a
genuine fault, the timeout, and that nothing throws for any input. The DOCX
path uses the real mammoth, which is CommonJS and loads under Jest. Byte
sniffing is tested against a real zip that is not a Word package.

## Still deferred

Signed downloads, invitation email, the author-merge UI, the grant wording's
legal review, and the member-facing provenance gap -- all on the Known gaps
list in `docs/knowledge-acquisition.md`.

OCR is a new deferral rather than an old one: it is the obvious follow-on to
this slice and deliberately out of scope. It is a second dependency, a per-page
cost, and an accuracy question that bears directly on whether a quoted passage
is really what a preacher said.
