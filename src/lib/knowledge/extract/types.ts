/**
 * What every extractor returns, and the bounds every extractor obeys.
 *
 * One shape for every format, so the chunker, the scripture scan and the
 * indexer never learn what a document used to be. A sermon recording cites a
 * timestamp and a book cites a page; both arrive here as the same thing with a
 * different marker list.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** The formats this layer can read. Decided from bytes, never from a client. */
export type DocumentKind = 'pdf' | 'docx' | 'pptx' | 'html' | 'text'

/** Where a page or slide begins, as an offset into `text`. */
export interface ExtractedPage {
  /** 1-based, as a reader counts them. */
  page: number
  offset: number
}

/** A heading, in document order, for the chunker's parent-heading rule. */
export interface ExtractedHeading {
  text: string
  offset: number
  /** 1 is the most prominent. Formats without real levels report 1. */
  level: number
}

export interface ExtractedDocument {
  text: string
  /** Empty for flat formats, which have no pages to cite. */
  pages: ExtractedPage[]
  headings: ExtractedHeading[]
  /** What the bytes actually were. */
  kind: DocumentKind
  /**
   * True when the file parsed but yielded almost no text.
   *
   * Nearly always a scan: a PDF of photographed pages is a valid PDF with no
   * text layer at all. Reported rather than thrown so the caller can tell a
   * member "this looks like a scan and needs OCR" instead of "extraction
   * failed", which would be true and useless.
   */
  looksScanned: boolean
}

export type ExtractionFailure =
  | 'empty_file'
  | 'unknown_format'
  | 'declared_type_mismatch'
  | 'too_large'
  | 'too_many_pages'
  | 'too_much_text'
  | 'corrupt'
  | 'encrypted'

/**
 * Every refusal from this layer, with a code a route can map to a message.
 *
 * The message is for a person uploading a file and says what to do; the code
 * is for the caller. Neither carries any of the file's content, because an
 * extraction error on an unparseable file is the one place a raw byte run
 * could otherwise end up in a log.
 */
export class ExtractionError extends Error {
  readonly code: ExtractionFailure

  constructor(code: ExtractionFailure, message: string) {
    super(message)
    this.name = 'ExtractionError'
    this.code = code
  }
}

/**
 * Bounds, per format where they differ.
 *
 * These exist so a file fails at the gate rather than consuming a worker. A
 * 900-page scanned book must be refused with a clear message in milliseconds,
 * not discovered an hour later by whoever is reading the job queue.
 */
export const EXTRACTION_LIMITS = {
  /** Largest upload this layer will look at, by format. */
  maxBytes: {
    pdf: 50 * 1024 * 1024,
    docx: 25 * 1024 * 1024,
    pptx: 50 * 1024 * 1024,
    html: 5 * 1024 * 1024,
    text: 10 * 1024 * 1024,
  } as Record<DocumentKind, number>,
  /** Pages or slides. A book longer than this is split before upload. */
  maxPages: 1500,
  /**
   * Characters of extracted text.
   *
   * Roughly a very long book. Past this the cost is the embedding bill rather
   * than the parse, and a document that large is better split by its owner
   * than silently truncated by us.
   */
  maxCharacters: 5_000_000,
  /**
   * Below this many characters per page, a PDF is reported as looking scanned.
   *
   * A text PDF carries hundreds of characters a page. A scan carries none, and
   * a mostly-image PDF with a caption or a page number carries a handful.
   */
  scannedCharsPerPage: 12,
} as const
