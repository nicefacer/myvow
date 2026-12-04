/**
 * DOCX and PPTX, read with the zip library this repository already has.
 *
 * Both are zips of XML. No new dependency is needed to read them, and the
 * parts that matter are small and well specified: a word document is one
 * `word/document.xml` of paragraphs, and a presentation is one XML per slide.
 *
 * The XML is walked with a tag scanner rather than a full parser, which is a
 * deliberate limit rather than a shortcut. These files are produced by Word
 * and PowerPoint, not hand-written, so the shapes are regular. What the
 * scanner must never do is interpret: it reads text runs and paragraph marks
 * and ignores everything else, so an unexpected element is dropped rather than
 * mis-read.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { unzipSync } from 'fflate'
import {
  ExtractionError,
  type ExtractedDocument,
  type ExtractedHeading,
  type ExtractedPage,
} from '@/lib/knowledge/extract/types'

function unzip(buf: Buffer): Record<string, Uint8Array> {
  try {
    return unzipSync(new Uint8Array(buf))
  } catch {
    throw new ExtractionError('corrupt', 'This file is not a readable Office document.')
  }
}

/** XML entities OOXML actually emits. Numeric forms are handled separately. */
const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
}

function decodeEntities(s: string): string {
  return s
    .replace(/&(amp|lt|gt|quot|apos);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
}

/**
 * Text content of the named elements, with a separator where a block ends.
 *
 * `textTag` is the run element that carries characters (`w:t`, `a:t`), and
 * `breakTags` are the elements whose close means "new line here".
 */
function scanXml(
  xml: string,
  textTag: string,
  breakTags: string[]
): { text: string; headingRanges: Array<{ start: number; end: number; level: number }> } {
  let out = ''
  const headingRanges: Array<{ start: number; end: number; level: number }> = []

  // Word marks a heading with a paragraph style. Captured per paragraph so a
  // heading's own text can be recorded with its offset.
  let paragraphStart = 0
  let paragraphLevel: number | null = null

  const tagRe = /<([^>]+)>/g
  let last = 0
  let inText = false
  let match: RegExpExecArray | null

  while ((match = tagRe.exec(xml))) {
    if (inText) out += decodeEntities(xml.slice(last, match.index))
    const tag = match[1]
    last = tagRe.lastIndex

    const closing = tag.startsWith('/')
    const name = (closing ? tag.slice(1) : tag).split(/[\s/>]/)[0]

    if (name === textTag) {
      // `<w:t/>` is an empty run, not an opening tag.
      inText = !closing && !tag.endsWith('/')
      continue
    }

    if (name === 'w:pStyle' && !closing) {
      const style = /w:val="([^"]*)"/.exec(tag)?.[1] ?? ''
      const level = /^Heading([1-9])$/.exec(style)?.[1]
      if (level) paragraphLevel = Number(level)
      continue
    }

    if (name === 'w:p' && !closing) {
      paragraphStart = out.length
      paragraphLevel = null
      continue
    }

    if (breakTags.includes(name) && (closing || tag.endsWith('/'))) {
      if (name === 'w:p' && paragraphLevel !== null && out.length > paragraphStart) {
        headingRanges.push({ start: paragraphStart, end: out.length, level: paragraphLevel })
        paragraphLevel = null
      }
      if (out.length > 0 && !out.endsWith('\n')) out += '\n'
    }
  }

  return { text: out, headingRanges }
}

export function extractDocx(buf: Buffer): ExtractedDocument {
  const files = unzip(buf)
  const part = files['word/document.xml']
  if (!part) {
    throw new ExtractionError('corrupt', 'This .docx has no document part and cannot be read.')
  }

  const xml = Buffer.from(part).toString('utf8')
  const { text, headingRanges } = scanXml(xml, 'w:t', ['w:p', 'w:br'])

  const headings: ExtractedHeading[] = headingRanges.map((h) => ({
    text: text.slice(h.start, h.end).trim(),
    offset: h.start,
    level: h.level,
  }))

  return {
    text,
    // A .docx has no fixed pages: pagination is decided when it is rendered,
    // so there is no page number this file could honestly cite.
    pages: [],
    headings: headings.filter((h) => h.text.length > 0),
    kind: 'docx',
    looksScanned: false,
  }
}

export function extractPptx(buf: Buffer): ExtractedDocument {
  const files = unzip(buf)

  // slide10 must not sort before slide2.
  const slideNames = Object.keys(files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/.exec(a)?.[1] ?? 0)
      const nb = Number(/slide(\d+)\.xml$/.exec(b)?.[1] ?? 0)
      return na - nb
    })

  if (slideNames.length === 0) {
    throw new ExtractionError('corrupt', 'This .pptx has no slides and cannot be read.')
  }

  const notesFor = (slideNumber: number): string => {
    const part = files[`ppt/notesSlides/notesSlide${slideNumber}.xml`]
    if (!part) return ''
    return scanXml(Buffer.from(part).toString('utf8'), 'a:t', ['a:p', 'a:br']).text
  }

  let text = ''
  const pages: ExtractedPage[] = []
  const headings: ExtractedHeading[] = []

  slideNames.forEach((name, index) => {
    const slideNumber = index + 1
    pages.push({ page: slideNumber, offset: text.length })

    const body = scanXml(Buffer.from(files[name]).toString('utf8'), 'a:t', ['a:p', 'a:br']).text
    const firstLine = body.split('\n').find((l) => l.trim().length > 0)?.trim() ?? ''
    // A slide's first line is its title in practice, and it is the only
    // heading a slide offers. Recorded as level 1 because slides have no
    // nesting to express.
    if (firstLine) headings.push({ text: firstLine, offset: text.length, level: 1 })

    text += body
    if (!text.endsWith('\n')) text += '\n'

    // Speaker notes carry the preacher's own wording more often than the
    // slide does, so they are extracted and kept with their slide.
    const notes = notesFor(slideNumber)
    if (notes.trim()) {
      text += `${notes.trimEnd()}\n`
    }
  })

  return { text, pages, headings, kind: 'pptx', looksScanned: false }
}
