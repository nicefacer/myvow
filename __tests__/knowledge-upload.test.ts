/**
 * @jest-environment node
 *
 * What a contributor is allowed to upload.
 *
 * The text validator is the new surface: the sermon pipeline never accepted an
 * uploaded text file, only a pasted transcript. A .txt of a 1954 sermon
 * somebody typed up is a large part of what an archive actually holds, and
 * accepting it means deciding what "is text" means in bytes rather than in a
 * file extension.
 *
 * The named refusals matter as much as the acceptances. A librarian with a
 * folder of scanned PDFs deserves to be told that is the reason and what to do
 * instead, not that their file "is not supported".
 */
import {
  isDeclaredTextType,
  looksLikeUtf8Text,
  MAX_TEXT_BYTES,
  refusalNameFor,
  validateTextUpload,
} from '@/lib/knowledge/upload'
import { slugify } from '@/lib/knowledge/contributor-schema'
import { sortNameFor } from '@/lib/knowledge/ingest'

function validate(text: string, type = 'text/plain', filename = 'sermon.txt') {
  return validateTextUpload({ buffer: Buffer.from(text, 'utf8'), declaredType: type, filename })
}

describe('looksLikeUtf8Text', () => {
  it('accepts plain text and text with accents', () => {
    expect(looksLikeUtf8Text(Buffer.from('Grace and peace.', 'utf8'))).toBe(true)
    expect(looksLikeUtf8Text(Buffer.from('Senor Garcia prayed.', 'utf8'))).toBe(true)
  })

  // The clearest signal of a binary file renamed to .txt.
  it('REGRESSION: refuses bytes containing a NUL', () => {
    expect(looksLikeUtf8Text(Buffer.from([0x68, 0x00, 0x69]))).toBe(false)
  })

  // Buffer.toString replaces a bad sequence with U+FFFD, so re-encoding gives
  // different bytes. A mojibake passage attributed to a named preacher is a
  // small libel, which is why this is checked rather than assumed.
  it('REGRESSION: refuses invalid UTF-8', () => {
    expect(looksLikeUtf8Text(Buffer.from([0xc3, 0x28]))).toBe(false)
    expect(looksLikeUtf8Text(Buffer.from([0xff, 0xfe, 0x41, 0x00]))).toBe(false)
  })
})

describe('validateTextUpload', () => {
  it('accepts a plain text file and returns its text', () => {
    const verdict = validate('Turn with me to Ephesians 5.')
    expect(verdict.ok).toBe(true)
    if (verdict.ok) {
      expect(verdict.text).toBe('Turn with me to Ephesians 5.')
      expect(verdict.contentType).toBe('text/plain')
      expect(verdict.filename).toBe('sermon.txt')
    }
  })

  it('accepts markdown and normalises the extension', () => {
    const verdict = validate('# Notes', 'text/markdown', 'notes.markdown')
    expect(verdict.ok).toBe(true)
    if (verdict.ok) expect(verdict.filename).toBe('notes.md')
  })

  // A browser that sends no type for a .txt is common. Treating an empty
  // declared type as plain text is safe because the bytes are checked anyway.
  it('treats a missing declared type as plain text, and still checks the bytes', () => {
    expect(isDeclaredTextType('')).toBe(true)
    const verdict = validateTextUpload({
      buffer: Buffer.from([0x00, 0x01]),
      declaredType: '',
      filename: 'a.txt',
    })
    expect(verdict.ok).toBe(false)
  })

  it('REGRESSION: refuses an empty file rather than creating an empty resource', () => {
    const verdict = validate('')
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) expect(verdict.status).toBe(400)
  })

  it('REGRESSION: refuses a file of only whitespace', () => {
    const verdict = validate('   \n\t  ')
    expect(verdict.ok).toBe(false)
  })

  it('refuses a file over the size limit, and says to split the work', () => {
    const verdict = validateTextUpload({
      buffer: Buffer.alloc(MAX_TEXT_BYTES + 1, 0x41),
      declaredType: 'text/plain',
      filename: 'book.txt',
    })
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) {
      expect(verdict.status).toBe(413)
      expect(verdict.error).toMatch(/split/i)
    }
  })

  // PDF and .docx stopped being named refusals when extraction shipped: they
  // are accepted now, through validateDocumentUpload rather than this
  // function, and knowledge-extract.test.ts covers that side. What this still
  // holds is that the TEXT validator does not quietly swallow one.
  it('REGRESSION: a PDF is not text, and is refused here rather than read as one', () => {
    expect(refusalNameFor('application/pdf')).toBeNull()
    const verdict = validate('%PDF-1.4', 'application/pdf', 'bulletin.pdf')
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) expect(verdict.status).toBe(415)
  })

  // The formats we genuinely cannot read are still named, because telling a
  // librarian which format is the problem is worth more than "unsupported".
  // 'Older Word (.doc)' rather than 'Word': the pre-2007 binary format is a
  // different parser from .docx, and .docx is accepted, so calling both
  // "Word" would tell somebody their Word file is unsupported when the one
  // they have is fine.
  it('REGRESSION: still names the formats we cannot read', () => {
    expect(refusalNameFor('application/msword')).toBe('Older Word (.doc)')
    expect(refusalNameFor('application/rtf')).toBe('RTF')
    expect(refusalNameFor('application/vnd.oasis.opendocument.text')).toBe('OpenDocument')
    expect(refusalNameFor('application/epub+zip')).toBe('ePub')
  })

  // HTML is not in the named list and must not slip through as "text/...".
  it('REGRESSION: refuses an unknown type, HTML included', () => {
    for (const type of ['text/html', 'application/octet-stream', 'image/png']) {
      const verdict = validate('<p>x</p>', type, 'a.html')
      expect(verdict.ok).toBe(false)
      if (!verdict.ok) expect(verdict.status).toBe(415)
    }
  })

  it('REGRESSION: reduces a traversing filename to a basename', () => {
    const verdict = validate('text', 'text/plain', '../../etc/passwd')
    expect(verdict.ok).toBe(true)
    if (verdict.ok) expect(verdict.filename).toBe('passwd.txt')
  })
})

describe('slugify', () => {
  it('produces a slug the database CHECK constraint accepts', () => {
    const pattern = /^[a-z0-9][a-z0-9-]*$/
    for (const name of [
      'Central Church of Christ, Nashville',
      "St. John's Preaching School",
      'ACU -- Center for Restoration Studies',
      '21st Century Christian',
    ]) {
      expect(slugify(name)).toMatch(pattern)
    }
  })

  // Lossy on purpose: the unique index on (denominationId, slug) catches the
  // collision, and the caller appends a discriminator. A clever uniquifier
  // here would hide it.
  it('collides for two congregations of the same name', () => {
    expect(slugify('Central Church of Christ')).toBe(slugify('central church of christ'))
  })

  it('leaves no trailing or leading separator', () => {
    expect(slugify('  --Central--  ')).toBe('central')
  })
})

describe('sortNameFor', () => {
  it('inverts a name for listing', () => {
    expect(sortNameFor('Marshall Keeble')).toBe('Keeble, Marshall')
    expect(sortNameFor('N. B. Hardeman')).toBe('Hardeman, N. B.')
  })

  it('leaves a single-word name alone', () => {
    expect(sortNameFor('Anonymous')).toBe('Anonymous')
  })
})
