/**
 * One way into text extraction, for every format.
 *
 * Callers hand over bytes and a declared type and receive an ExtractedDocument
 * or an ExtractionError with a code. They do not choose an extractor, and they
 * never learn what the file was until it has been read: deciding the format
 * from the bytes is what stops a mislabelled upload reaching a parser that
 * cannot read it and reporting corruption instead of the real problem.
 *
 * The bounds live here rather than in each extractor so that nothing can be
 * added later that forgets them.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { extractDocx, extractPptx } from '@/lib/knowledge/extract/ooxml'
import { extractHtml, extractText } from '@/lib/knowledge/extract/html'
import { extractPdf } from '@/lib/knowledge/extract/pdf'
import { kindFromDeclaredType, sniffDocument } from '@/lib/knowledge/extract/sniff'
import {
  EXTRACTION_LIMITS,
  ExtractionError,
  type DocumentKind,
  type ExtractedDocument,
} from '@/lib/knowledge/extract/types'

export {
  EXTRACTION_LIMITS,
  ExtractionError,
  type DocumentKind,
  type ExtractedDocument,
  type ExtractionFailure,
} from '@/lib/knowledge/extract/types'
export { sniffDocument, kindFromDeclaredType } from '@/lib/knowledge/extract/sniff'

export interface ExtractInput {
  bytes: Buffer
  /** What the client said it was. Checked against the bytes, never trusted. */
  contentType?: string | null
  filename?: string | null
}

const READABLE: Record<DocumentKind, string> = {
  pdf: 'PDF',
  docx: 'Word document',
  pptx: 'PowerPoint presentation',
  html: 'web page',
  text: 'text file',
}

export async function extractDocument(input: ExtractInput): Promise<ExtractedDocument> {
  const { bytes } = input

  if (!bytes || bytes.length === 0) {
    throw new ExtractionError('empty_file', 'That file is empty.')
  }

  const kind = sniffDocument(bytes)
  if (!kind) {
    throw new ExtractionError(
      'unknown_format',
      'That file is not a format this library can read. Upload a PDF, Word document, PowerPoint, web page or text file.'
    )
  }

  // A declared type that disagrees with the bytes is refused rather than
  // quietly corrected. Being wrong about what you uploaded is worth saying out
  // loud: it is how a renamed file, or a file swapped in transit, shows up.
  const declared = kindFromDeclaredType(input.contentType)
  if (declared && declared !== kind) {
    throw new ExtractionError(
      'declared_type_mismatch',
      `That file is described as a ${READABLE[declared]} but its contents are a ${READABLE[kind]}.`
    )
  }

  const limit = EXTRACTION_LIMITS.maxBytes[kind]
  if (bytes.length > limit) {
    throw new ExtractionError(
      'too_large',
      `That ${READABLE[kind]} is ${Math.round(bytes.length / 1024 / 1024)}MB; the limit is ${Math.round(limit / 1024 / 1024)}MB.`
    )
  }

  const extracted =
    kind === 'pdf'
      ? await extractPdf(bytes)
      : kind === 'docx'
        ? extractDocx(bytes)
        : kind === 'pptx'
          ? extractPptx(bytes)
          : kind === 'html'
            ? extractHtml(bytes)
            : extractText(bytes)

  if (extracted.text.length > EXTRACTION_LIMITS.maxCharacters) {
    throw new ExtractionError(
      'too_much_text',
      'That file holds more text than can be indexed in one document. Split it and upload the parts.'
    )
  }
  if (extracted.pages.length > EXTRACTION_LIMITS.maxPages) {
    throw new ExtractionError(
      'too_many_pages',
      `That file has ${extracted.pages.length} pages; the limit is ${EXTRACTION_LIMITS.maxPages}.`
    )
  }

  return extracted
}
