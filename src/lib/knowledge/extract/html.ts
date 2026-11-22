/**
 * HTML and plain text.
 *
 * HTML goes through sanitize-html BEFORE anything is read out of it, not
 * after. Script and style content is not document text, and a pipeline that
 * stripped tags first would carry the body of a <script> into the corpus as
 * prose -- which would then be chunked, embedded, and one day quoted back to a
 * member as teaching.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import sanitizeHtml from 'sanitize-html'
import {
  type ExtractedDocument,
  type ExtractedHeading,
} from '@/lib/knowledge/extract/types'

const BLOCK = new Set([
  'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'tr', 'blockquote', 'pre', 'br',
])

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&nbsp;': ' ',
}

function decodeEntities(s: string): string {
  return s
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
}

/**
 * Unicode spaces to ordinary ones.
 *
 * Written as code points rather than literal characters because this
 * repository is plain ASCII and a literal non-breaking space would be
 * transliterated away by the next person to touch the file -- silently
 * removing the fix.
 */
function normaliseSpaces(s: string): string {
  return s.replace(
    /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g,
    ' '
  )
}

export function extractHtml(buf: Buffer): ExtractedDocument {
  // Allow no tags and no attributes: what survives is the document's words.
  // nonTextTags is what removes script and style CONTENT rather than merely
  // their tags, which is the whole reason sanitising comes first.
  const safe = sanitizeHtml(buf.toString('utf8'), {
    allowedTags: [...BLOCK, 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    allowedAttributes: {},
    nonTextTags: ['script', 'style', 'textarea', 'noscript', 'template', 'iframe'],
  })

  let text = ''
  const headings: ExtractedHeading[] = []
  let headingLevel: number | null = null
  let headingStart = 0

  const tagRe = /<([^>]+)>/g
  let last = 0
  let match: RegExpExecArray | null

  while ((match = tagRe.exec(safe))) {
    text += decodeEntities(safe.slice(last, match.index))
    last = tagRe.lastIndex

    const raw = match[1]
    const closing = raw.startsWith('/')
    const name = (closing ? raw.slice(1) : raw).split(/[\s/>]/)[0].toLowerCase()

    const level = /^h([1-6])$/.exec(name)?.[1]
    if (level && !closing) {
      headingLevel = Number(level)
      headingStart = text.length
    }
    if (level && closing && headingLevel !== null) {
      const captured = text.slice(headingStart).trim()
      if (captured) headings.push({ text: captured, offset: headingStart, level: headingLevel })
      headingLevel = null
    }

    if (BLOCK.has(name) && text.length > 0 && !text.endsWith('\n')) text += '\n'
  }
  text += decodeEntities(safe.slice(last))

  return {
    // Collapse the runs of blank lines markup leaves behind, without joining
    // paragraphs that were genuinely separate.
    //
    // Unicode spaces become ordinary ones first. sanitize-html turns &nbsp;
    // into U+00A0 before this code sees it, and a non-breaking space inside
    // extracted text is invisible and consequential: the scripture quote
    // checker compares word runs, so a verse quoted from a web page would
    // differ from the corpus by a character nobody can see.
    text: normaliseSpaces(text)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    pages: [],
    headings,
    kind: 'html',
    looksScanned: false,
  }
}

export function extractText(buf: Buffer): ExtractedDocument {
  const text = buf.toString('utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n')

  // A line that is short, non-empty, and followed by a blank line reads as a
  // heading in a plain-text sermon outline. Deliberately conservative: a
  // wrong heading costs a chunk the wrong parent, so only the clearest shape
  // counts, and prose that merely ends a paragraph early is left alone.
  const headings: ExtractedHeading[] = []
  let offset = 0
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    const next = lines[i + 1]
    const previous = i > 0 ? lines[i - 1].trim() : ''
    if (
      trimmed.length > 0 &&
      trimmed.length <= 80 &&
      !trimmed.endsWith('.') &&
      next !== undefined &&
      next.trim() === '' &&
      previous === ''
    ) {
      headings.push({ text: trimmed, offset, level: 1 })
    }
    offset += line.length + 1
  }

  return { text, pages: [], headings, kind: 'text', looksScanned: false }
}
