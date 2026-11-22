/**
 * What a file actually is, decided from its bytes.
 *
 * The declared type is a claim by whoever uploaded it. src/lib/sermons/
 * audio-upload.ts already works this way for audio, and the reason is the
 * same: a declared `application/pdf` that begins `PK` is a zip, and an
 * extractor that trusted the label would hand zip bytes to a PDF parser and
 * report a corrupt PDF rather than a mislabelled file.
 *
 * Pure: bytes in, a kind out. No database, no network.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { unzipSync } from 'fflate'
import { type DocumentKind } from '@/lib/knowledge/extract/types'

/** Declared content types this layer accepts, mapped to what they claim to be. */
const DECLARED: Record<string, DocumentKind> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/html': 'html',
  'application/xhtml+xml': 'html',
  'text/plain': 'text',
  'text/markdown': 'text',
}

export function kindFromDeclaredType(contentType: string | null | undefined): DocumentKind | null {
  if (!contentType) return null
  const bare = contentType.split(';')[0].trim().toLowerCase()
  return DECLARED[bare] ?? null
}

function startsWith(buf: Buffer, bytes: number[]): boolean {
  if (buf.length < bytes.length) return false
  return bytes.every((b, i) => buf[i] === b)
}

/**
 * Which OOXML document a zip holds, by looking for the part that defines it.
 *
 * DOCX and PPTX are both zips and share a magic number, so the only honest way
 * to tell them apart is to open the container. Returns null for a zip that is
 * neither, which includes an ordinary archive someone renamed.
 */
function ooxmlKind(buf: Buffer): DocumentKind | null {
  let names: string[]
  try {
    names = Object.keys(unzipSync(new Uint8Array(buf)))
  } catch {
    return null
  }
  if (names.includes('word/document.xml')) return 'docx'
  if (names.some((n) => n.startsWith('ppt/slides/slide'))) return 'pptx'
  return null
}

/** Whether these bytes decode as UTF-8 text with no NUL and few controls. */
function looksLikeText(buf: Buffer): boolean {
  const sample = buf.subarray(0, 4096)
  if (sample.includes(0)) return false
  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(sample)
  if (decoded.includes('�')) return false
  // Control characters other than tab, newline and carriage return.
  let control = 0
  for (const ch of decoded) {
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) control++
  }
  return control / Math.max(decoded.length, 1) < 0.01
}

/** Whether text bytes look like markup rather than prose. */
function looksLikeHtml(buf: Buffer): boolean {
  const head = buf.subarray(0, 2048).toString('utf8').trimStart().toLowerCase()
  return (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    (head.startsWith('<') && /<(html|head|body|div|p|h1|article)\b/.test(head))
  )
}

/**
 * The kind these bytes really are, or null.
 *
 * Order matters: binary signatures first, because a PDF or a zip can contain
 * byte runs that would otherwise pass the text test.
 */
export function sniffDocument(buf: Buffer): DocumentKind | null {
  if (buf.length === 0) return null

  // "%PDF-"
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'

  // Local file header "PK\x03\x04". The empty and spanned-archive variants
  // ("PK\x05\x06", "PK\x07\x08") are not documents we can read.
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) return ooxmlKind(buf)

  if (!looksLikeText(buf)) return null
  return looksLikeHtml(buf) ? 'html' : 'text'
}
