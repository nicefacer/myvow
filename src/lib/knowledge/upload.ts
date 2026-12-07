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
 * PDF and DOCX are refused, and said so plainly rather than silently dropped:
 * reading them means shipping a document parser, which is a dependency
 * decision this slice does not make. See docs/knowledge-acquisition.md.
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

/** Types we recognise well enough to refuse by name instead of generically. */
const NAMED_REFUSALS: Readonly<Record<string, string>> = {
  'application/pdf': 'PDF',
  'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'application/rtf': 'RTF',
  'application/vnd.oasis.opendocument.text': 'OpenDocument',
}

export function isDeclaredTextType(type: string): boolean {
  return type in DECLARED_TEXT
}

export function refusalNameFor(type: string): string | null {
  return NAMED_REFUSALS[type] ?? null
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
      error: `${named} files cannot be read yet. Paste the text instead, or upload a .txt file.`,
    }
  }

  const declared = DECLARED_TEXT[input.declaredType]
  if (!declared) {
    return {
      ok: false,
      status: 415,
      error: 'Upload audio or a plain text file, or paste the text.',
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
