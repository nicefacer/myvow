/**
 * PDF text, through pdf.js.
 *
 * The one format here that needs a real parser. A PDF's text is a sequence of
 * positioned glyph runs with its own font encodings, usually inside compressed
 * streams, and there is no honest shortcut: a hand-rolled reader works on the
 * files you tested and silently returns nothing for the rest.
 *
 * pdf.js is used through its legacy build, which is the one meant for Node --
 * the default build expects browser APIs. Workers are disabled because this
 * runs inside a job already, and a worker thread per document would multiply
 * the memory of a queue that is deliberately bounded.
 *
 * What this will NOT do is OCR. A scanned book is a valid PDF carrying images
 * and no text layer, and it parses perfectly into nothing. That case is
 * reported as `looksScanned` so a member is told their file needs OCR rather
 * than that extraction failed.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import {
  EXTRACTION_LIMITS,
  ExtractionError,
  type ExtractedDocument,
  type ExtractedPage,
} from '@/lib/knowledge/extract/types'

// pdf.js is loaded through a bare require below, so its document and page
// handles arrive untyped and are annotated `any` where they are held. The
// shapes this file actually reads are named properly instead (PdfTextItem),
// which is where a wrong assumption would bite.
type PdfTextItem = { str?: string; hasEOL?: boolean }

/**
 * Where pdf.js keeps the fonts it ships with.
 *
 * Resolved from the package rather than written as a path, so it still points
 * at the right place wherever node_modules ends up -- including inside the
 * Docker image, where the working directory is not the repository root.
 */
function standardFontsDir(): string {
  const pkg = require.resolve('pdfjs-dist/package.json')
  return `${pkg.slice(0, pkg.length - 'package.json'.length)}standard_fonts/`
}

async function loadPdfjs(): Promise<any> {
  // Imported lazily so that a route which never touches a PDF does not pay to
  // load the parser, and so a test that fakes it need not resolve the module.
  return import('pdfjs-dist/legacy/build/pdf.mjs')
}

export async function extractPdf(buf: Buffer): Promise<ExtractedDocument> {
  const pdfjs = await loadPdfjs()

  let doc: any
  try {
    doc = await pdfjs.getDocument({
      // A copy, because pdf.js transfers and detaches the buffer it is given
      // and the caller still owns theirs.
      data: new Uint8Array(buf),
      disableWorker: true,
      isEvalSupported: false,
      // Never fetch anything a document references. A PDF that could pull a
      // remote font or map would make opening an upload a request to a host
      // the uploader chose.
      useSystemFonts: false,
      disableFontFace: true,
      // Points at the fonts shipped inside the package. Without it pdf.js
      // warns once per document, and the warning is the only thing that would
      // ever appear in the logs from a perfectly good extraction.
      standardFontDataUrl: standardFontsDir(),
    }).promise
  } catch (err) {
    const name = (err as { name?: string })?.name
    if (name === 'PasswordException') {
      throw new ExtractionError(
        'encrypted',
        'This PDF is password-protected. Remove the password and upload it again.'
      )
    }
    throw new ExtractionError('corrupt', 'This PDF could not be read.')
  }

  const pageCount: number = doc.numPages
  if (pageCount > EXTRACTION_LIMITS.maxPages) {
    throw new ExtractionError(
      'too_many_pages',
      `This PDF has ${pageCount} pages; the limit is ${EXTRACTION_LIMITS.maxPages}. Split it and upload the parts.`
    )
  }

  let text = ''
  const pages: ExtractedPage[] = []

  try {
    for (let n = 1; n <= pageCount; n++) {
      pages.push({ page: n, offset: text.length })
      const page = await doc.getPage(n)
      const content = await page.getTextContent()

      let pageText = ''
      for (const item of content.items as PdfTextItem[]) {
        if (typeof item.str !== 'string') continue
        pageText += item.str
        // pdf.js marks the end of a visual line; without it every page
        // arrives as one run-on line and sentence splitting falls apart.
        if (item.hasEOL) pageText += '\n'
      }
      // Release the page before the next one: a long book otherwise holds
      // every page's operator list at once.
      page.cleanup()

      text += pageText
      if (!text.endsWith('\n')) text += '\n'

      if (text.length > EXTRACTION_LIMITS.maxCharacters) {
        throw new ExtractionError(
          'too_much_text',
          'This PDF holds more text than can be indexed in one document. Split it and upload the parts.'
        )
      }
    }
  } finally {
    await doc.destroy()
  }

  const perPage = text.trim().length / Math.max(pageCount, 1)
  return {
    text,
    pages,
    // A PDF's headings are a visual property -- larger type, bold, whitespace
    // -- not a structural one, so claiming to know them would be a guess. The
    // chunker falls back to its own topic-transition rule for these.
    headings: [],
    kind: 'pdf',
    looksScanned: perPage < EXTRACTION_LIMITS.scannedCharsPerPage,
  }
}
