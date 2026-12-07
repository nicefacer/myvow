# Document extraction: which parser, and what it must refuse

Written 2026-11-18, ahead of the document-extraction slice deferred from
`2026-11-14-knowledge-acquisition-network.md`. Nothing here is implemented
yet; this is the dependency decision that slice needs made first, with the
evidence it was made on.

Every number and behaviour below was produced by installing the candidates and
running them, not read off a README.

## The constraint that settles it

| | |
|---|---|
| CI | `NODE_VERSION: 20` (`.github/workflows/pipeline.yml`) |
| Runtime | `node:22-alpine` (`Dockerfile`) |

A dependency has to satisfy the **lower** of the two, so Node 20. That is worth
fixing separately -- testing on 20 and shipping on 22 means CI is not
exercising the runtime -- but until it is, Node 20 is the bar.

Measured engine requirements:

| Candidate | Version | Licence | `engines.node` | Verdict |
|---|---|---|---|---|
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | `>=22.13.0 \|\| >=24` | **fails CI's Node 20** |
| `pdfjs-dist` | 4.10.38 | Apache-2.0 | `>=20` | **fits** |
| `unpdf` | 2.2.1 | MIT | `>=24` | **fails both** |
| `pdf-parse` | 2.4.5 | Apache-2.0 | `>=20.16.0 <21 \|\| >=22.3.0` | fits |
| `mupdf` | -- | **AGPL** | -- | **fails the licence gate** |
| `mammoth` | 1.13.0 | BSD-2-Clause | `>=12.0.0` | **fits** |

`mupdf` is ruled out by the repository's own policy, not by preference: the
compliance gate fails on `AGPL-3.0` among others. `unpdf` was the attractive
modern wrapper and is simply out of reach on this toolchain.

## Recommendation

**`pdfjs-dist@4.10.38` for PDF, `mammoth@1.13.0` for DOCX.**

Mozilla's own parser, Apache-2.0, the major line that still supports Node 20,
and `mammoth` is the settled choice for DOCX with no real competitor at this
size. `npm audit --omit=dev` reported **0 vulnerabilities** for both.

### What it costs

`pdfjs-dist` is **37 MB installed**, and `--omit=optional` does not reduce it
-- the weight is its own content, not its optional native canvas:

```
18M  legacy/          the Node-compatible build (what we import)
14M  build/           the browser build (unused here)
1.9M image_decoders/
1.7M cmaps/           needed for CJK text
1.2M web/             the bundled viewer (unused here)
804K standard_fonts/
```

`@napi-rs/canvas` is an *optional* dependency (twelve platform binaries, and
the first trial install pulled all of them). **Text extraction works without
it** -- verified. So the Dockerfile should install with `--omit=optional`, and
the unused `build/`, `web/` and `image_decoders/` directories are candidates
for pruning in the image if 37 MB matters.

### How it must be called

Verified working with the hardening an untrusted upload requires:

```js
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
await pdfjs.getDocument({
  data,
  isEvalSupported: false,   // CVE-2024-4367 was arbitrary JS via a crafted
  disableFontFace: true,    // font; this is the documented mitigation
  useSystemFonts: false,
}).promise
```

It logs `Ensure that the standardFontDataUrl API parameter is provided` unless
`standardFontDataUrl` points at the package's `standard_fonts/`. Harmless for
text extraction, but set it so the job's logs stay readable.

## What the job must refuse, and why

Three inputs were run through it. The third is the finding that matters.

| Input | Result |
|---|---|
| 4 KB of `/dev/urandom` named `.pdf` | `InvalidPDFException` in 56 ms |
| Truncated `%PDF-1.4` header | `InvalidPDFException` in 0 ms |
| **Valid PDF, one page, no text operators** | **opens fine, 0 characters** |

Hostile bytes are rejected cleanly and fast, which is what the EXTRACT job
needs. But a **scanned** document -- a photographed bulletin, which is a large
part of what a congregation's archive actually holds -- is a perfectly valid
PDF with no text layer at all. It parses "successfully" and yields nothing.

If the job treated that as success, the resource would walk the whole pipeline
to READY with an empty body, zero passages and no retrievability: it would look
to the contributor exactly like material that had been accepted and indexed,
and it would never answer anybody's question. That is the quiet failure this
subsystem is most prone to, and it is the same class of problem as counting
retrievals as attributions.

**So an extraction yielding no usable text must FAIL the resource with a note
the contributor can act on**, not accept it. Something like: *"We could read
the file but found no text in it -- it looks like a scan or a photograph. We
cannot read images yet. Paste the text, upload a .txt, or send us a version
with a text layer."* The `ResourceStatus` machine already has `FAILED` with
exactly this contract ("We can retry it; you do not need to upload it again"),
and `resource-status.ts` will need that wording adjusted for this case, because
here a retry alone will not help.

A sensible threshold is a minimum character count rather than zero -- a scan
with a stray watermark can yield six characters -- and it belongs beside
`MAX_TEXT_CHARS` in `src/lib/knowledge/upload.ts`.

OCR is the obvious follow-on and is deliberately **not** in scope: it is a
second dependency, a per-page cost, and an accuracy question that bears
directly on whether a quoted passage is really what a preacher said.

## One trap, recorded so nobody loses an hour to it twice

A hand-built PDF that puts a whole paragraph in a single `Tj` operator is
**silently truncated** by pdfjs -- in testing, 318 characters came back as 99,
with no warning and no error. Real PDF writers emit one `Tj` per line, and a
fixture built that way extracts completely (80 alphanumerics versus 260 for the
same text).

It is a fixture-construction trap rather than a product bug: no document a
contributor sends will have a 300-character `Tj`. But it looks exactly like the
scan case from the outside -- "parsed fine, no usable text" -- so it is worth
knowing before concluding the extractor is broken.

Separately, the `standardFontDataUrl` warning really is harmless to the text,
as stated above: supplying it changed nothing about what was extracted. It is
set anyway, so the job's logs stay readable, and next.config.js traces the
`standard_fonts` directory into the standalone output because nothing imports
it statically.

## What the slice then needs

1. `pdfjs-dist@4.10.38` and `mammoth@1.13.0` as production dependencies, and
   `--omit=optional` in the Dockerfile install.
2. `src/lib/knowledge/extract.ts`: the hardened call above, a page cap, a
   byte cap, a minimum-usable-text check, and no SDK error escaping the module
   (the pattern `blob.ts` already follows).
3. `ResourceSourceType.DOCUMENT` accepted by `createResource` and the intake
   route, replacing today's deliberate refusal.
4. `ResourceJobKind.EXTRACT` implemented in `runKnowledgeJob`, which currently
   throws `Document extraction is not implemented.` on purpose.
5. `allowedContentTypesFor` widened for the knowledge prefix only -- never the
   sermon prefix -- plus magic-byte sniffing for both formats, as
   `validateAudioUpload` does rather than trusting the declared type.
6. The refusal wording above, and tests for all three inputs in the table.
