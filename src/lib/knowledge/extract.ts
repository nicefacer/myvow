/**
 * Reading text out of an uploaded document.
 *
 * PDF through pdfjs-dist (Mozilla's own, Apache-2.0) and DOCX through mammoth.
 * The choice and the evidence for it are in
 * docs/superpowers/specs/2026-11-18-document-extraction-parser-choice.md; the
 * short version is that CI runs Node 20 while the Dockerfile ships Node 22, so
 * a dependency has to satisfy the lower, which pins both to the majors used
 * here.
 *
 * Two properties this module exists to hold.
 *
 * NOTHING AN UPLOADER SENDS GETS TO RUN. A PDF is a program format: it carries
 * fonts, JavaScript and image codecs, and CVE-2024-4367 was arbitrary script
 * execution in pdf.js through a crafted font. So eval is off, font faces are
 * off, system fonts are off, pages are capped, and the parse happens behind a
 * timeout. No parser error leaves this module either -- the same rule
 * blob.ts follows, because a parser message can quote the bytes it choked on.
 *
 * A DOCUMENT WE CANNOT READ IS NOT A DOCUMENT WE ACCEPT. This is the finding
 * that shaped the module: a scanned bulletin -- a photograph of a page, which
 * is much of what a congregation's archive actually holds -- is a perfectly
 * valid PDF with no text layer. It parses *successfully* and yields nothing.
 * Accepting that would walk the resource to READY with an empty body, zero
 * passages and no retrievability, looking to the contributor exactly like
 * material that had been accepted and indexed, and answering nobody. So an
 * extraction with no usable text is refused, by name, with something they can
 * act on.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import path from 'path'


/**
 * The parsers, behind a port.
 *
 * Same seam as SermonAiAdapter and BlobPort, and here it earns its keep twice
 * over. pdfjs-dist 4.x is ESM-only and uses `import.meta.url`, which Jest's
 * CommonJS runtime cannot load at all -- so without this, none of the policy
 * below (the timeout, the usable-text threshold, the error mapping) could be
 * unit tested. The real parsers are exercised against real fixtures by
 * `npm run extract:verify`, which runs in plain Node where a dynamic import of
 * ESM works.
 *
 * It also keeps the 37 MB parser out of any process that is not reading a
 * document.
 */
export interface DocumentReaderPort {
  /** The text of each page, in order. Throws on an unreadable file. */
  readPdfPages(buffer: Buffer): Promise<{ pages: string[]; pageCount: number }>
  /** The raw text of a Word document. Throws on an unreadable file. */
  readDocxText(buffer: Buffer): Promise<string>
}

/** Pages read from one PDF. An archive's scans run long; a sermon does not. */
export const MAX_PDF_PAGES = 400

/**
 * How long a single document may be parsed for.
 *
 * A malformed or adversarial file can make a parser work for a very long time
 * without ever failing. The job runner retries three times, so an unbounded
 * parse would occupy a worker for as long as the file wanted it to.
 */
export const EXTRACT_TIMEOUT_MS = 60_000

/**
 * The least text a document must yield to count as readable.
 *
 * Not zero, deliberately. A scan often carries a stray watermark, a page
 * number or a few characters of OCR noise, so a zero-length test would pass
 * files that are still unreadable in every sense that matters. Two hundred
 * characters is less than a paragraph: anything a contributor meant to
 * contribute clears it easily, and nothing that is really an image does.
 */
export const MIN_USABLE_TEXT_CHARS = 200

export type DocumentKind = 'PDF' | 'DOCX'

export type ExtractResult =
  | { ok: true; text: string; pages: number | null }
  | {
      ok: false
      /**
       * NO_TEXT is the contributor's to fix and ours to explain; UNREADABLE
       * and FAILED are not the same thing as each other either. The job runner
       * routes on this rather than on a message.
       */
      reason: 'NO_TEXT' | 'UNREADABLE' | 'TIMEOUT' | 'FAILED'
      /** Written for the contributor to read. */
      message: string
    }

/** Said to a contributor whose file we could open but not read. */
export const NO_TEXT_MESSAGE =
  'We could open this file but found almost no text in it, which usually means it is a scan or a photograph of the page rather than a document. We cannot read text out of images yet. You could paste the text in, upload a .txt, or send a version that has a text layer.'

const UNREADABLE_MESSAGE =
  'We could not read this file. It may be damaged, password-protected, or not really the format its name suggests. Try opening it yourself and saving a fresh copy.'

const TIMEOUT_MESSAGE =
  'This file took too long to read, so we stopped. If it is very large, splitting it into its parts will work better.'

/**
 * Collapses the whitespace a PDF text layer produces.
 *
 * pdfjs returns positioned runs, not sentences: a line can arrive as a dozen
 * items and a hyphenated word split across two. Joining with single spaces and
 * collapsing runs is as far as this goes -- it does NOT rejoin hyphenated
 * words or guess at paragraphs, because both are guesses about somebody else's
 * text, and the chunker downstream normalises whitespace anyway.
 */
export function tidyExtractedText(raw: string): string {
  return (
    raw
      .replace(/\u0000/g, '')
      // Horizontal whitespace only. \s would match the newlines too, so this
      // pass would collapse every blank line and the paragraph rule below
      // would never see one -- which is how a document's paragraphs get lost.
      .replace(/[ \t\u00a0]+/g, ' ')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]*\n[ \t]*/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  )
}

/** Whether what was read is worth calling a document. */
export function hasUsableText(text: string): boolean {
  // Letters and digits only: a page of bullet glyphs or layout dashes is not
  // text, and would otherwise clear a plain length test.
  const substantive = text.replace(/[^\p{L}\p{N}]/gu, '')
  return substantive.length >= MIN_USABLE_TEXT_CHARS
}

/** Rejects a promise that outruns its welcome, without leaking the timer. */
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ExtractTimeout()), ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

class ExtractTimeout extends Error {
  constructor() {
    super('Extraction timed out.')
    this.name = 'ExtractTimeout'
  }
}

/**
 * The real parsers.
 *
 * Imported dynamically so neither is loaded until a document is actually being
 * read. The pdfjs options are the hardening: isEvalSupported:false is the
 * documented mitigation for CVE-2024-4367 (arbitrary script execution through
 * a crafted font), and the font settings stop the parser reaching for anything
 * outside the file it was given.
 */
/**
 * The directory holding pdfjs's standard font metrics.
 *
 * Resolved from the installed package rather than guessed from cwd, which
 * differs between the dev server, a cron invocation and the standalone build.
 * next.config.js traces this directory into the standalone output explicitly,
 * because nothing statically imports it.
 */
function standardFontsPath(): string {
  const pkg = require.resolve('pdfjs-dist/package.json')
  return `${path.join(path.dirname(pkg), 'standard_fonts')}${path.sep}`
}

export const documentReader: DocumentReaderPort = {
  async readPdfPages(buffer) {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    let doc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']> | null = null
    try {
      doc = await pdfjs.getDocument({
        // A copy: pdfjs transfers ownership of the array it is given, and the
        // caller still holds this buffer to store the object.
        data: new Uint8Array(buffer),
        isEvalSupported: false,
        disableFontFace: true,
        useSystemFonts: false,
        // Text extraction needs no canvas and no worker thread.
        isOffscreenCanvasSupported: false,
        // Where the metrics for the fourteen standard fonts live. A PDF that
        // names Helvetica without embedding it -- which most archive scans and
        // most exports do -- makes pdfjs ask for these, and without them it
        // logs a warning on every document. Verified not to change the text
        // extracted; this is to keep the job's logs readable.
        standardFontDataUrl: standardFontsPath(),
      }).promise

      const pageCount = doc.numPages
      const pages: string[] = []
      for (let p = 1; p <= Math.min(pageCount, MAX_PDF_PAGES); p += 1) {
        const page = await doc.getPage(p)
        const content = await page.getTextContent()
        pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '))
        // Released as we go: a 400-page document held page by page is the
        // difference between tens of megabytes and hundreds.
        page.cleanup()
      }
      return { pages, pageCount }
    } finally {
      // Always, including after a throw: an undestroyed document keeps its
      // buffers alive for the life of the process.
      if (doc) await doc.destroy().catch(() => undefined)
    }
  },

  async readDocxText(buffer) {
    const mammoth = await import('mammoth')
    // Raw text, not HTML: the corpus stores prose, the chunker has no use for
    // markup, and extractRawText does far less work on a hostile file.
    const { value } = await mammoth.extractRawText({ buffer })
    return value ?? ''
  },
}

/** Policy over the PDF reader: the caps, the threshold, the error mapping. */
async function extractPdf(buffer: Buffer, reader: DocumentReaderPort): Promise<ExtractResult> {
  try {
    const { pages, pageCount } = await withTimeout(
      reader.readPdfPages(buffer),
      EXTRACT_TIMEOUT_MS
    )
    const text = tidyExtractedText(pages.join('\n'))
    if (!hasUsableText(text)) {
      return { ok: false, reason: 'NO_TEXT', message: NO_TEXT_MESSAGE }
    }
    return { ok: true, text, pages: pageCount }
  } catch (err) {
    return pdfFailure(err)
  }
}

/**
 * Turns a parser error into a reason, without letting the error out.
 *
 * Logged by name only. A pdfjs message can quote the malformed bytes it choked
 * on, and those bytes came from an upload.
 */
function pdfFailure(err: unknown): ExtractResult {
  const name = err instanceof Error ? err.name : typeof err
  if (err instanceof ExtractTimeout) {
    console.error('[knowledge] pdf extraction timed out')
    return { ok: false, reason: 'TIMEOUT', message: TIMEOUT_MESSAGE }
  }
  console.error('[knowledge] pdf extraction failed', { name })
  // InvalidPDFException, PasswordException and MissingPDFException are all
  // "we cannot read your file", which is the contributor's to act on.
  if (
    name === 'InvalidPDFException' ||
    name === 'PasswordException' ||
    name === 'MissingPDFException'
  ) {
    return { ok: false, reason: 'UNREADABLE', message: UNREADABLE_MESSAGE }
  }
  return { ok: false, reason: 'FAILED', message: UNREADABLE_MESSAGE }
}

/** Policy over the DOCX reader. */
async function extractDocx(buffer: Buffer, reader: DocumentReaderPort): Promise<ExtractResult> {
  try {
    const raw = await withTimeout(reader.readDocxText(buffer), EXTRACT_TIMEOUT_MS)
    const text = tidyExtractedText(raw)
    if (!hasUsableText(text)) {
      return { ok: false, reason: 'NO_TEXT', message: NO_TEXT_MESSAGE }
    }
    return { ok: true, text, pages: null }
  } catch (err) {
    const name = err instanceof Error ? err.name : typeof err
    if (err instanceof ExtractTimeout) {
      console.error('[knowledge] docx extraction timed out')
      return { ok: false, reason: 'TIMEOUT', message: TIMEOUT_MESSAGE }
    }
    console.error('[knowledge] docx extraction failed', { name })
    return { ok: false, reason: 'UNREADABLE', message: UNREADABLE_MESSAGE }
  }
}

/**
 * Reads a document, or says why it could not be read.
 *
 * Never throws. Every outcome a contributor could cause is a verdict with a
 * message, so the caller decides what it means for the resource rather than
 * catching an exception and guessing.
 */
export async function extractDocument(
  input: { buffer: Buffer; kind: DocumentKind },
  reader: DocumentReaderPort = documentReader
): Promise<ExtractResult> {
  if (input.buffer.byteLength === 0) {
    return { ok: false, reason: 'UNREADABLE', message: UNREADABLE_MESSAGE }
  }
  return input.kind === 'PDF'
    ? extractPdf(input.buffer, reader)
    : extractDocx(input.buffer, reader)
}
