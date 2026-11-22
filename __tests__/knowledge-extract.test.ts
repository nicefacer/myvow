/**
 * @jest-environment node
 *
 * Reading text out of a contributed document, driven through the real parsers.
 *
 * Node environment: pdfjs resolves its browser build under jsdom, and this is
 * the Node path the job actually runs.
 *
 * The three cases in the table below are the ones the parser spec
 * (docs/superpowers/specs/2026-11-18-document-extraction-parser-choice.md) was
 * written around, and the third is the reason this slice has a branch that
 * looks redundant:
 *
 *   hostile bytes      -> refused, fast
 *   truncated header   -> refused, fast
 *   valid PDF, no text -> OPENS FINE, yields nothing
 *
 * A scanned bulletin is the third case, and it is much of what a
 * congregation's archive holds. Accepting it would walk the resource to READY
 * with an empty body and no passages -- looking, to the contributor, exactly
 * like material that had been accepted and indexed, and answering nobody.
 */
import { readFileSync } from 'fs'
import path from 'path'
import {
  MIN_USABLE_TEXT_CHARS,
  NO_TEXT_MESSAGE,
  extractDocument,
  hasUsableText,
  tidyExtractedText,
  type DocumentReaderPort,
} from '@/lib/knowledge/extract'
import {
  MAX_DOCUMENT_BYTES,
  isDeclaredDocumentType,
  refusalNameFor,
  sniffDocument,
  validateDocumentUpload,
} from '@/lib/knowledge/upload'

const FIXTURES = path.join(__dirname, 'fixtures')
const fixture = (name: string) => readFileSync(path.join(FIXTURES, name))

const READABLE_PDF = 'knowledge-readable.pdf'
const SCANNED_PDF = 'knowledge-scanned.pdf'
const READABLE_DOCX = 'knowledge-readable.docx'
const PLAIN_ZIP = 'knowledge-not-a-docx.zip'

const DOCX_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * The PDF parser behind a fake.
 *
 * pdfjs-dist 4.x is ESM-only and uses `import.meta.url`, which Jest's
 * CommonJS runtime cannot load, so the real parser cannot run in this file.
 * That is what `npm run extract:verify` is for: it drives the real pdfjs and
 * the real mammoth over these same fixtures in plain Node, and asserts the
 * same three outcomes.
 *
 * What is tested here is the policy -- the usable-text threshold, the error
 * mapping, the timeout -- which is where the decisions live. The DOCX path
 * uses the REAL mammoth below, because mammoth is CommonJS and loads fine.
 */
function fakeReader(overrides: Partial<DocumentReaderPort> = {}): DocumentReaderPort {
  return {
    async readPdfPages() {
      return { pages: [], pageCount: 0 }
    },
    async readDocxText() {
      return ''
    },
    ...overrides,
  }
}

/** A reader whose PDF side throws the error pdfjs throws for a given case. */
function throwingPdfReader(name: string): DocumentReaderPort {
  return fakeReader({
    async readPdfPages() {
      const err = new Error('refused')
      err.name = name
      throw err
    },
  })
}

/** A real paragraph: comfortably past MIN_USABLE_TEXT_CHARS, as the fixtures are. */
const LONG_BODY =
  'The covenant of marriage is not a contract between two people only, but a promise ' +
  'made before God and before the congregation that witnessed it. A promise of that kind ' +
  'is kept by grace and not by willpower, and it is kept daily rather than once. ' +
  'Brethren, the question is never whether you feel like keeping it this morning.'

describe('tidyExtractedText', () => {
  // pdfjs returns positioned runs, not sentences, so a line arrives as many
  // items. Collapsing is as far as this goes: it must not rejoin hyphenated
  // words or invent paragraphs, both of which are guesses about someone's text.
  it('collapses the runs a text layer produces', () => {
    expect(tidyExtractedText('The   covenant \t of marriage ')).toBe(
      'The covenant of marriage'
    )
  })

  it('strips NULs, which a malformed file can carry', () => {
    expect(tidyExtractedText('a\u0000b')).toBe('ab')
  })

  it('keeps paragraph breaks but collapses runs of them', () => {
    expect(tidyExtractedText('one\n\n\n\ntwo')).toBe('one\n\ntwo')
  })
})

describe('hasUsableText', () => {
  it('accepts a real paragraph', () => {
    expect(hasUsableText('a'.repeat(MIN_USABLE_TEXT_CHARS))).toBe(true)
  })

  it('REGRESSION: refuses less than a paragraph', () => {
    expect(hasUsableText('a'.repeat(MIN_USABLE_TEXT_CHARS - 1))).toBe(false)
    expect(hasUsableText('')).toBe(false)
  })

  // The threshold is not zero on purpose: a scan often carries a page number
  // or a watermark, so a zero-length test would pass files that are still
  // unreadable in every sense that matters.
  it('REGRESSION: refuses a scan carrying only a page number', () => {
    expect(hasUsableText('12')).toBe(false)
    expect(hasUsableText('Page 3 of 48')).toBe(false)
  })

  // Counts letters and digits, so a page of layout glyphs is not text.
  it('REGRESSION: refuses a page of punctuation and dashes', () => {
    expect(hasUsableText('-'.repeat(1000))).toBe(false)
    expect(hasUsableText('. '.repeat(1000))).toBe(false)
  })
})

describe('sniffDocument', () => {
  it('recognises a PDF and a Word package by their bytes', () => {
    expect(sniffDocument(fixture(READABLE_PDF))).toBe('application/pdf')
    expect(sniffDocument(fixture(READABLE_DOCX))).toBe(DOCX_TYPE)
  })

  // A .docx is a zip, so the signature alone cannot tell it from any other
  // zip. Handing an arbitrary archive to a document parser is how a zip bomb
  // gets read, so the member names are what decide.
  it('REGRESSION: refuses a zip that is not a Word package', () => {
    expect(sniffDocument(fixture(PLAIN_ZIP))).toBeNull()
  })

  it('REGRESSION: refuses text, audio and random bytes', () => {
    expect(sniffDocument(Buffer.from('Just a sermon, typed up.'))).toBeNull()
    expect(sniffDocument(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(32)]))).toBeNull()
    expect(sniffDocument(Buffer.alloc(64, 0xff))).toBeNull()
  })

  it('refuses something too short to have a signature', () => {
    expect(sniffDocument(Buffer.from('%PD'))).toBeNull()
  })
})

describe('validateDocumentUpload', () => {
  function validate(name: string, declaredType: string, filename = name) {
    return validateDocumentUpload({ buffer: fixture(name), declaredType, filename })
  }

  it('accepts a PDF and normalises its name', () => {
    const verdict = validate(READABLE_PDF, 'application/pdf', 'bulletin.PDF')
    expect(verdict.ok).toBe(true)
    if (verdict.ok) {
      expect(verdict.kind).toBe('PDF')
      expect(verdict.filename).toBe('bulletin.pdf')
    }
  })

  it('accepts a .docx', () => {
    const verdict = validate(READABLE_DOCX, DOCX_TYPE, 'lesson.docx')
    expect(verdict.ok).toBe(true)
    if (verdict.ok) expect(verdict.kind).toBe('DOCX')
  })

  // The declared type is a claim by the uploader, exactly as with audio.
  it('REGRESSION: refuses a zip declared as a .docx', () => {
    const verdict = validate(PLAIN_ZIP, DOCX_TYPE, 'lesson.docx')
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) {
      expect(verdict.status).toBe(415)
      expect(verdict.error).toMatch(/does not contain a document of the declared type/i)
    }
  })

  it('REGRESSION: refuses a PDF declared as a .docx, and the reverse', () => {
    expect(validate(READABLE_PDF, DOCX_TYPE).ok).toBe(false)
    expect(validate(READABLE_DOCX, 'application/pdf').ok).toBe(false)
  })

  it('refuses an empty file and an oversized one', () => {
    const empty = validateDocumentUpload({
      buffer: Buffer.alloc(0),
      declaredType: 'application/pdf',
      filename: 'a.pdf',
    })
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.status).toBe(400)

    const huge = validateDocumentUpload({
      buffer: Buffer.alloc(MAX_DOCUMENT_BYTES + 1, 0x25),
      declaredType: 'application/pdf',
      filename: 'a.pdf',
    })
    expect(huge.ok).toBe(false)
    if (!huge.ok) expect(huge.status).toBe(413)
  })

  it('REGRESSION: reduces a traversing filename to a basename', () => {
    const verdict = validate(READABLE_PDF, 'application/pdf', '../../etc/passwd')
    expect(verdict.ok).toBe(true)
    if (verdict.ok) expect(verdict.filename).toBe('passwd.pdf')
  })

  // A scan passes validation and is refused later, by the parser, with a
  // message about scans. Doing the parse in the request would time out a
  // contributor's browser on a 400-page upload.
  it('accepts a scan here, because readability is the parser\'s question', () => {
    expect(validate(SCANNED_PDF, 'application/pdf').ok).toBe(true)
  })
})

describe('what is still refused by name', () => {
  // PDF and .docx left this list when extraction shipped. What remains is
  // named so a librarian is told which format is the problem.
  it('REGRESSION: no longer refuses PDF or .docx by name', () => {
    expect(refusalNameFor('application/pdf')).toBeNull()
    expect(refusalNameFor(DOCX_TYPE)).toBeNull()
    expect(isDeclaredDocumentType('application/pdf')).toBe(true)
    expect(isDeclaredDocumentType(DOCX_TYPE)).toBe(true)
  })

  it('still names the formats we cannot read', () => {
    expect(refusalNameFor('application/msword')).toBe('Older Word (.doc)')
    expect(refusalNameFor('application/rtf')).toBe('RTF')
    expect(refusalNameFor('application/vnd.oasis.opendocument.text')).toBe('OpenDocument')
    expect(refusalNameFor('application/epub+zip')).toBe('ePub')
  })
})

describe('extractDocument', () => {
  it('reads a PDF through the reader and reports its page count', async () => {
    const result = await extractDocument(
      { buffer: fixture(READABLE_PDF), kind: 'PDF' },
      fakeReader({
        async readPdfPages() {
          return { pages: [LONG_BODY], pageCount: 3 }
        },
      })
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.text).toContain('The covenant of marriage is not a contract')
      // The document's real page count, not the number of pages read: a
      // 500-page scan is still a 500-page document.
      expect(result.pages).toBe(3)
    }
  })

  // The real mammoth, over the real fixture: it is CommonJS and loads here.
  it('reads a .docx with the real parser', async () => {
    const result = await extractDocument({ buffer: fixture(READABLE_DOCX), kind: 'DOCX' })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.text).toContain('The covenant of marriage is not a contract')
      // A Word file has no page count that means anything before layout.
      expect(result.pages).toBeNull()
    }
  })

  // THE case this slice exists for. A valid PDF with no text layer opens fine
  // and yields nothing; the real-parser behaviour is pinned by extract:verify.
  it('REGRESSION: refuses a text-free document by name, with something the contributor can do', async () => {
    const result = await extractDocument(
      { buffer: fixture(SCANNED_PDF), kind: 'PDF' },
      fakeReader({
        async readPdfPages() {
          // What a scan yields: a page that opened, with nothing on it.
          return { pages: [''], pageCount: 1 }
        },
      })
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe('NO_TEXT')
      expect(result.message).toBe(NO_TEXT_MESSAGE)
      expect(result.message).toMatch(/scan or a photograph/i)
      expect(result.message).toMatch(/paste the text/i)
    }
  })

  // A watermark or a page number is not text, and must not clear the gate.
  it('REGRESSION: refuses a scan carrying only a page number', async () => {
    const result = await extractDocument(
      { buffer: fixture(SCANNED_PDF), kind: 'PDF' },
      fakeReader({
        async readPdfPages() {
          return { pages: ['3', 'Page 4 of 12'], pageCount: 2 }
        },
      })
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('NO_TEXT')
  })

  // The three errors pdfjs raises for a file we cannot read are all the
  // contributor's to act on, and are mapped apart from a genuine fault.
  it.each(['InvalidPDFException', 'PasswordException', 'MissingPDFException'])(
    'REGRESSION: maps %s to UNREADABLE rather than a system failure',
    async (name) => {
      const result = await extractDocument(
        { buffer: fixture(READABLE_PDF), kind: 'PDF' },
        throwingPdfReader(name)
      )
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.reason).toBe('UNREADABLE')
        expect(result.message).toMatch(/damaged, password-protected/i)
      }
    }
  )

  // An unexpected parser fault IS ours, and the job should retry it. Keeping
  // it apart from UNREADABLE is what stops a transient bug being reported to
  // a contributor as a problem with their file.
  it('REGRESSION: maps an unexpected fault to FAILED, which is retryable', async () => {
    const result = await extractDocument(
      { buffer: fixture(READABLE_PDF), kind: 'PDF' },
      throwingPdfReader('TypeError')
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('FAILED')
  })

  it('REGRESSION: refuses an empty buffer before reaching a parser', async () => {
    let called = false
    const result = await extractDocument(
      { buffer: Buffer.alloc(0), kind: 'PDF' },
      fakeReader({
        async readPdfPages() {
          called = true
          return { pages: [LONG_BODY], pageCount: 1 }
        },
      })
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('UNREADABLE')
    expect(called).toBe(false)
  })

  it('REGRESSION: refuses a zip handed to the real Word parser', async () => {
    const result = await extractDocument({ buffer: fixture(PLAIN_ZIP), kind: 'DOCX' })
    expect(result.ok).toBe(false)
  })

  // A malformed file can make a parser work indefinitely without failing. The
  // job runner retries three times, so an unbounded parse would hold a worker
  // for as long as the file wanted it.
  it('REGRESSION: gives up on a parser that never returns', async () => {
    jest.useFakeTimers()
    try {
      const pending = extractDocument(
        { buffer: fixture(READABLE_PDF), kind: 'PDF' },
        fakeReader({
          readPdfPages: () => new Promise(() => undefined),
        })
      )
      await jest.advanceTimersByTimeAsync(120_000)
      const result = await pending
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.reason).toBe('TIMEOUT')
        expect(result.message).toMatch(/took too long/i)
      }
    } finally {
      jest.useRealTimers()
    }
  })

  // Never throws: every outcome an uploader can cause is a verdict, so the
  // job decides what it means rather than catching and guessing.
  it('returns a verdict for every input rather than throwing', async () => {
    const inputs: Buffer[] = [
      Buffer.alloc(0),
      Buffer.from('nonsense'),
      Buffer.alloc(2048, 0x00),
      fixture(PLAIN_ZIP),
      fixture(READABLE_DOCX),
    ]
    for (const buffer of inputs) {
      await expect(
        extractDocument({ buffer, kind: 'DOCX' })
      ).resolves.toHaveProperty('ok')
      await expect(
        extractDocument({ buffer, kind: 'PDF' }, throwingPdfReader('InvalidPDFException'))
      ).resolves.toHaveProperty('ok')
    }
  })
})
