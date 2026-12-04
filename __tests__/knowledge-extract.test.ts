/**
 * @jest-environment node
 */

/**
 * Text extraction: what a file really is, and what comes out of it.
 *
 * Every fixture here is a real file of its format, built by
 * scripts in the repository rather than mocked, because the thing most worth
 * testing is whether a parser reads a container correctly and that is exactly
 * what a mock cannot tell you.
 *
 * The property that matters most is not "a PDF yields its text" -- it is that
 * the FORMAT IS DECIDED FROM THE BYTES. A declared type is a claim by whoever
 * uploaded the file, and an extractor that trusted it would hand zip bytes to
 * a PDF parser and report a corrupt PDF rather than a mislabelled file.
 */
import { readFileSync } from 'fs'
import path from 'path'
import {
  extractDocument,
  sniffDocument,
  kindFromDeclaredType,
  ExtractionError,
  EXTRACTION_LIMITS,
} from '@/lib/knowledge/extract'

const DIR = path.join(process.cwd(), '__tests__/fixtures/extract')
const fixture = (name: string) => readFileSync(path.join(DIR, name))

describe('sniffDocument', () => {
  it('knows each format by its bytes', () => {
    expect(sniffDocument(fixture('sample.pdf'))).toBe('pdf')
    expect(sniffDocument(fixture('sample.docx'))).toBe('docx')
    expect(sniffDocument(fixture('sample.pptx'))).toBe('pptx')
    expect(sniffDocument(Buffer.from('<!doctype html><p>Hi</p>'))).toBe('html')
    expect(sniffDocument(Buffer.from('Just a sermon outline.'))).toBe('text')
  })

  // DOCX and PPTX share a magic number, so the only honest way to tell them
  // apart is to open the container and look for the part that defines each.
  it('REGRESSION: tells two zip-based formats apart by looking inside', () => {
    expect(sniffDocument(fixture('sample.docx'))).toBe('docx')
    expect(sniffDocument(fixture('sample.pptx'))).toBe('pptx')
    expect(sniffDocument(fixture('plain.zip'))).toBeNull()
  })

  it('refuses binary that is no format it knows', () => {
    expect(sniffDocument(Buffer.from([0x00, 0x01, 0x02, 0x03, 0x00, 0xff]))).toBeNull()
    expect(sniffDocument(Buffer.alloc(0))).toBeNull()
  })

  it('maps declared content types, and only the ones it accepts', () => {
    expect(kindFromDeclaredType('application/pdf')).toBe('pdf')
    expect(kindFromDeclaredType('text/html; charset=utf-8')).toBe('html')
    expect(kindFromDeclaredType('application/x-msdownload')).toBeNull()
    expect(kindFromDeclaredType(null)).toBeNull()
  })
})

describe('the declared type is checked, never trusted', () => {
  it('REGRESSION: refuses a zip described as a PDF', async () => {
    await expect(
      extractDocument({ bytes: fixture('sample.docx'), contentType: 'application/pdf' })
    ).rejects.toMatchObject({ code: 'declared_type_mismatch' })
  })

  it('REGRESSION: refuses a PDF described as a Word document', async () => {
    await expect(
      extractDocument({
        bytes: fixture('sample.pdf'),
        contentType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
    ).rejects.toMatchObject({ code: 'declared_type_mismatch' })
  })

  it('reads a file whose declaration is absent, since the bytes decide', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.docx') })
    expect(doc.kind).toBe('docx')
  })
})

describe('Word documents', () => {
  it('reads paragraphs, entities and runs split mid-sentence', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.docx') })
    expect(doc.kind).toBe('docx')
    // Two runs inside one paragraph must join without a break between them.
    expect(doc.text).toContain('Husbands, love your wives. Ephesians 5:25 says so.')
    expect(doc.text).toContain('Listen first & speak second.')
  })

  it('records headings with their level and offset', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.docx') })
    expect(doc.headings.map((h) => [h.text, h.level])).toEqual([
      ['Marriage and Forgiveness', 1],
      ['Practical steps', 2],
    ])
    for (const h of doc.headings) {
      expect(doc.text.slice(h.offset, h.offset + h.text.length)).toBe(h.text)
    }
  })

  // A .docx has no fixed pages: pagination happens when it is rendered, so
  // there is no page number the file could honestly cite.
  it('claims no pages, because a Word document has none', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.docx') })
    expect(doc.pages).toEqual([])
  })
})

describe('presentations', () => {
  it('reads slides in their real order, not their alphabetical one', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.pptx') })
    expect(doc.pages.map((p) => p.page)).toEqual([1, 2, 3])
    // slide10 sorts before slide2 as a string; the third slide must still be
    // the one numbered 10 in the file.
    expect(doc.text.indexOf('Covenant')).toBeLessThan(doc.text.indexOf('Repentance'))
    expect(doc.text.indexOf('Repentance')).toBeLessThan(doc.text.indexOf('Restoration'))
  })

  it("keeps the speaker's notes, which carry the preacher's own wording", async () => {
    const doc = await extractDocument({ bytes: fixture('sample.pptx') })
    expect(doc.text).toContain('Tell the story about the harbour.')
  })

  it('treats each slide as a page and its first line as a heading', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.pptx') })
    expect(doc.headings.map((h) => h.text)).toEqual(['Covenant', 'Repentance', 'Restoration'])
    expect(doc.pages[0].offset).toBe(0)
  })
})

describe('PDFs', () => {
  it('reads text, page by page', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.pdf') })
    expect(doc.kind).toBe('pdf')
    expect(doc.pages.map((p) => p.page)).toEqual([1, 2])
    expect(doc.text).toContain('Marriage is a covenant, not a contract.')
    expect(doc.text).toContain('Ephesians 5:25 calls husbands to love.')
  })

  it('offsets each page at the point its text begins', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.pdf') })
    expect(doc.text.slice(doc.pages[1].offset)).toContain('Ephesians 5:25')
    expect(doc.text.slice(0, doc.pages[1].offset)).not.toContain('Ephesians 5:25')
  })

  // A scan is a valid PDF of photographs with no text layer. It parses
  // perfectly into nothing, so "extraction failed" would be true and useless.
  it('REGRESSION: reports a text-free PDF as looking scanned rather than failing', async () => {
    const doc = await extractDocument({ bytes: fixture('scanned.pdf') })
    expect(doc.looksScanned).toBe(true)
    expect(doc.pages).toHaveLength(2)
  })

  it('does not call an ordinary PDF a scan', async () => {
    const doc = await extractDocument({ bytes: fixture('sample.pdf') })
    expect(doc.looksScanned).toBe(false)
  })
})

describe('HTML', () => {
  // Script content is not document text. Stripping tags first would carry the
  // body of a <script> into the corpus as prose, to be chunked, embedded and
  // one day quoted back to a member as teaching.
  //
  // sanitize-html drops script and style content by default, so that much
  // would hold even without this extractor's own nonTextTags list. The next
  // test covers what the list actually adds, which is the part a mutation can
  // remove without anything noticing.
  it('REGRESSION: drops script and style CONTENT, not merely their tags', async () => {
    const html = Buffer.from(
      '<html><head><style>.a{color:red}</style><script>var secret="alert me"</script></head>' +
        '<body><h1>On Patience</h1><p>Bear with one another.</p></body></html>'
    )
    const doc = await extractDocument({ bytes: html })
    expect(doc.text).toContain('On Patience')
    expect(doc.text).toContain('Bear with one another.')
    expect(doc.text).not.toContain('alert me')
    expect(doc.text).not.toContain('color:red')
  })

  // noscript, template and iframe are NOT in sanitize-html's default
  // nonTextTags, so their text survives unless this extractor names them.
  // A <template> is markup a page never displays and an <iframe> fallback is
  // addressed to browsers, not readers; either would enter the corpus as
  // teaching the author never wrote.
  it('REGRESSION: drops the content of noscript, template and iframe too', async () => {
    const html = Buffer.from(
      '<p>Real teaching.</p>' +
        '<noscript>Enable JavaScript to continue</noscript>' +
        '<template><p>Unrendered boilerplate</p></template>' +
        '<iframe>Your browser cannot show frames</iframe>'
    )
    const doc = await extractDocument({ bytes: html })
    expect(doc.text).toContain('Real teaching.')
    expect(doc.text).not.toContain('Enable JavaScript')
    expect(doc.text).not.toContain('Unrendered boilerplate')
    expect(doc.text).not.toContain('cannot show frames')
  })

  it('records headings and separates block elements', async () => {
    const doc = await extractDocument({
      bytes: Buffer.from('<h2>Second</h2><p>One.</p><p>Two.</p>'),
    })
    expect(doc.headings).toEqual([{ text: 'Second', offset: 0, level: 2 }])
    expect(doc.text).toContain('One.\nTwo.')
  })

  it('decodes entities', async () => {
    const doc = await extractDocument({ bytes: Buffer.from('<p>Grace &amp; peace&nbsp;to you</p>') })
    expect(doc.text).toContain('Grace & peace to you')
  })
})

describe('plain text', () => {
  it('normalises line endings and finds outline headings', async () => {
    const doc = await extractDocument({
      bytes: Buffer.from('Introduction\r\n\r\nWe begin here.\r\n\r\nFirst Point\r\n\r\nAnd continue.'),
    })
    expect(doc.text).not.toContain('\r')
    // 'Introduction' counts too: it is a short line alone at the head of the
    // document, which is exactly the shape of a title.
    expect(doc.headings.map((h) => h.text)).toEqual(['Introduction', 'First Point'])
  })

  // A wrong heading costs a chunk the wrong parent, so only the clearest
  // shape counts: a short line, alone between blank lines, not a sentence.
  it('does not mistake a short sentence for a heading', async () => {
    const doc = await extractDocument({
      bytes: Buffer.from('He wept.\n\nThen he spoke at length about the covenant.'),
    })
    expect(doc.headings).toEqual([])
  })
})

describe('bounds', () => {
  it('refuses an empty file', async () => {
    await expect(extractDocument({ bytes: Buffer.alloc(0) })).rejects.toMatchObject({
      code: 'empty_file',
    })
  })

  it('refuses a format it cannot read', async () => {
    await expect(
      extractDocument({ bytes: Buffer.from([0x00, 0xff, 0x00, 0xff, 0x00]) })
    ).rejects.toMatchObject({ code: 'unknown_format' })
  })

  // The refusal has to arrive at the gate. A 900-page scan must fail in
  // milliseconds, not be discovered an hour later in the job queue.
  it('REGRESSION: refuses an oversized file before parsing it', async () => {
    const huge = Buffer.concat([
      Buffer.from('<p>'),
      Buffer.alloc(EXTRACTION_LIMITS.maxBytes.html + 1, 0x61),
    ])
    await expect(extractDocument({ bytes: huge })).rejects.toMatchObject({ code: 'too_large' })
  })

  it('every refusal is an ExtractionError carrying a code', async () => {
    const err = await extractDocument({ bytes: Buffer.alloc(0) }).catch((e) => e)
    expect(err).toBeInstanceOf(ExtractionError)
    expect(err.code).toBe('empty_file')
    expect(typeof err.message).toBe('string')
  })
})
