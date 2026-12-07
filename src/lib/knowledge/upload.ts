/**
 * What a contributor is allowed to upload.
 *
 * Audio reuses the sermon validator outright (src/lib/sermons/audio-upload.ts):
 * it already reads the first bytes rather than trusting the browser's declared
 * type, and a second implementation would be a second thing to get wrong.
 *
 * Text is this file's own problem, because the sermon pipeline never had an
 * uploaded text file -- only a pasted transcript. A .txt of a 1954 sermon
 * someone typed up is a large part of what an archive actually holds, so it is
 * accepted here, read as UTF-8 and checked to be text in fact and not only by
 * extension.
 *
 * PDF and DOCX are accepted as of the extraction slice. This file decides
 * only whether a document may be STORED; whether it can be READ is
 * extractDocument's question, answered in the job rather than in the request,
 * because parsing a 400-page scan inside an HTTP request would time out
 * somebody's browser. A scan therefore passes here and is refused later, by
 * name, with a message about scans.
 *
 * What is still refused by name is the formats we cannot read at all -- older
 * binary .doc, RTF, OpenDocument, ePub -- because telling a librarian which
 * format is the problem is worth more than "unsupported".
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { MAX_BLOB_BYTES } from '@/lib/storage/blob'

/** The largest text file worth accepting. A long book is not one resource. */
export const MAX_TEXT_BYTES = 2 * 1024 * 1024
export const MAX_TEXT_CHARS = 1_000_000
export const MAX_AUDIO_UPLOAD_BYTES = MAX_BLOB_BYTES

export type TextContentType = 'text/plain' | 'text/markdown'

/** Declared types browsers actually send for a text file. */
const DECLARED_TEXT: Readonly<Record<string, TextContentType>> = {
  'text/plain': 'text/plain',
  'text/markdown': 'text/markdown',
  'text/x-markdown': 'text/markdown',
  '': 'text/plain',
}

const EXTENSION: Readonly<Record<TextContentType, string>> = {
  'text/plain': '.txt',
  'text/markdown': '.md',
}

/**
 * Types we recognise well enough to refuse by name instead of generically.
 *
 * PDF and .docx left this list when extraction shipped -- they are accepted
 * now. What remains is the formats we still cannot read, and naming them is
 * the point: a librarian with a folder of .doc files deserves to be told that
 * is the reason and what to do instead, not that their file "is not
 * supported".
 */
const NAMED_REFUSALS: Readonly<Record<string, string>> = {
  /** The pre-2007 binary format. A different parser entirely from .docx. */
  'application/msword': 'Older Word (.doc)',
  'application/rtf': 'RTF',
  'application/vnd.oasis.opendocument.text': 'OpenDocument',
  'application/epub+zip': 'ePub',
}

export function isDeclaredTextType(type: string): boolean {
  return type in DECLARED_TEXT
}

export function refusalNameFor(type: string): string | null {
  return NAMED_REFUSALS[type] ?? null
}

export type DocumentContentType =
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * The largest document worth accepting.
 *
 * Higher than the text ceiling because a scanned-and-OCRd volume is legitimately
 * large, and lower than the audio ceiling because a document that big is a
 * collection rather than one resource.
 */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024

/** Declared types browsers actually send for the two formats we can read. */
const DECLARED_DOCUMENT: Readonly<Record<string, DocumentContentType>> = {
  'application/pdf': 'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

const DOCUMENT_EXTENSION: Readonly<Record<DocumentContentType, string>> = {
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
}

export function isDeclaredDocumentType(type: string): boolean {
  return type in DECLARED_DOCUMENT
}

/**
 * What the bytes actually are, or null.
 *
 * The same standard sniffAudio applies, for the same reason: a declared type
 * is a claim by the uploader. A .docx is a zip, so the signature alone cannot
 * tell it from any other zip -- the member name check is what does, and it
 * matters because handing an arbitrary zip to a document parser is how a zip
 * bomb gets read.
 */
export function sniffDocument(buf: Buffer): DocumentContentType | null {
  if (buf.byteLength < 8) return null
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  // Local file header of a zip. An empty or spanned archive starts PK\x05\x06
  // or PK\x07\x08 and carries no entries, so neither can be a .docx.
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    // A Word file always names this part. Searched in the first 4 KB, where
    // the central directory of a real .docx puts its early entries.
    const head = buf.subarray(0, Math.min(buf.byteLength, 4096)).toString('latin1')
    if (head.includes('word/') || head.includes('[Content_Types].xml')) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    }
  }
  return null
}

export type DocumentVerdict =
  | { ok: true; contentType: DocumentContentType; filename: string; kind: 'PDF' | 'DOCX' }
  | { ok: false; status: 400 | 413 | 415; error: string }

/**
 * Whether an uploaded document may be stored.
 *
 * Deliberately says nothing about whether it can be READ: that needs the
 * parser, which runs in the job rather than in the request. A scan passes here
 * and is refused later, by extractDocument, with a message about scans. Doing
 * the parse in the request instead would make a 400-page upload time out
 * somebody's browser.
 */
export function validateDocumentUpload(input: {
  buffer: Buffer
  declaredType: string
  filename: string
}): DocumentVerdict {
  const size = input.buffer.byteLength
  if (size === 0) return { ok: false, status: 400, error: 'The file is empty.' }
  if (size > MAX_DOCUMENT_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `A document must be ${MAX_DOCUMENT_BYTES} bytes or smaller. Split a long work into its parts.`,
    }
  }

  const declared = DECLARED_DOCUMENT[input.declaredType]
  if (!declared) {
    return { ok: false, status: 415, error: 'Upload a PDF or a Word (.docx) file.' }
  }
  const actual = sniffDocument(input.buffer)
  if (!actual || actual !== declared) {
    return {
      ok: false,
      status: 415,
      error: 'That file does not contain a document of the declared type.',
    }
  }

  const base = (input.filename.split(/[/\\]/).pop() ?? '').trim()
  const dot = base.lastIndexOf('.')
  const stem = (dot > 0 ? base.slice(0, dot) : base) || 'resource'
  return {
    ok: true,
    contentType: actual,
    filename: `${stem}${DOCUMENT_EXTENSION[actual]}`,
    kind: actual === 'application/pdf' ? 'PDF' : 'DOCX',
  }
}

/**
 * Whether these bytes are plausibly UTF-8 text.
 *
 * A NUL byte is the clearest signal of a binary file renamed to .txt, and the
 * round trip catches invalid UTF-8 -- Buffer.toString replaces a bad sequence
 * with U+FFFD, so re-encoding produces different bytes. Both matter because
 * the stored text is chunked, embedded and quoted back to a reader: a mojibake
 * passage attributed to a named preacher is a small libel.
 */
export function looksLikeUtf8Text(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false
  const decoded = buffer.toString('utf8')
  if (decoded.includes('�')) return false
  return Buffer.from(decoded, 'utf8').equals(buffer)
}

export type TextVerdict =
  | { ok: true; contentType: TextContentType; filename: string; text: string }
  | { ok: false; status: 400 | 413 | 415; error: string }

export function validateTextUpload(input: {
  buffer: Buffer
  declaredType: string
  filename: string
}): TextVerdict {
  const size = input.buffer.byteLength
  if (size === 0) return { ok: false, status: 400, error: 'The file is empty.' }
  if (size > MAX_TEXT_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `A text file must be ${MAX_TEXT_BYTES} bytes or smaller. Split a long work into its parts.`,
    }
  }

  const named = refusalNameFor(input.declaredType)
  if (named) {
    return {
      ok: false,
      status: 415,
      error: `${named} files cannot be read yet. Save it as a PDF or .docx, paste the text, or upload a .txt file.`,
    }
  }

  const declared = DECLARED_TEXT[input.declaredType]
  if (!declared) {
    return {
      ok: false,
      status: 415,
      error: 'Upload audio, a PDF, a Word (.docx) file or plain text, or paste the text.',
    }
  }
  if (!looksLikeUtf8Text(input.buffer)) {
    return {
      ok: false,
      status: 415,
      error: 'That file does not contain readable text. Save it as UTF-8 plain text and try again.',
    }
  }

  const text = input.buffer.toString('utf8')
  if (!text.trim()) return { ok: false, status: 400, error: 'The file contains no text.' }
  if (text.length > MAX_TEXT_CHARS) {
    return { ok: false, status: 413, error: 'That text is too long. Split it into its parts.' }
  }

  const base = (input.filename.split(/[/\\]/).pop() ?? '').trim()
  const dot = base.lastIndexOf('.')
  const stem = (dot > 0 ? base.slice(0, dot) : base) || 'resource'
  return { ok: true, contentType: declared, filename: `${stem}${EXTENSION[declared]}`, text }
}
