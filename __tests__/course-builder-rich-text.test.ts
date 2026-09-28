/**
 * @jest-environment node
 */
import {
  sanitizeRichText,
  RichTextError,
  richTextToPlainText,
  readingMinutes,
  referencedMediaIds,
  docFromPlainText,
  countWords,
  RICH_TEXT_LIMITS,
} from '@/lib/course-builder/rich-text'
import { richTextToHtml, escapeHtml } from '@/lib/course-builder/rich-text-html'

const MEDIA = '3f1c2b4a-1111-4222-8333-444455556666'
const para = (text: string, marks?: unknown[]) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] })

describe('sanitizeRichText', () => {
  it('accepts the nodes the course editor produces', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
        para('Hello', [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com' } }]),
        { type: 'bulletList', content: [{ type: 'listItem', content: [para('one')] }] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [para('done')] }] },
        { type: 'reflectionBlock', content: [para('Think about it')] },
        { type: 'callout', attrs: { tone: 'scripture' }, content: [para('Love is patient')] },
        { type: 'image', attrs: { mediaId: MEDIA, alt: 'A picture' } },
        {
          type: 'table',
          content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { colspan: 1 }, content: [para('h')] }] }],
        },
      ],
    }
    const out = sanitizeRichText(doc)
    expect(out.content).toHaveLength(8)
    expect(out.content[1].content?.[0].marks).toEqual([{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com' } }])
  })

  it('rejects a node type the editor cannot produce', () => {
    expect(() => sanitizeRichText({ type: 'doc', content: [{ type: 'iframe', attrs: { src: 'https://evil' } }] })).toThrow(RichTextError)
    expect(() => sanitizeRichText({ type: 'doc', content: [{ type: 'script' }] })).toThrow(/Unsupported block/)
  })

  it('rejects anything that is not a document', () => {
    expect(() => sanitizeRichText(null)).toThrow(RichTextError)
    expect(() => sanitizeRichText({ type: 'paragraph' })).toThrow(RichTextError)
    expect(() => sanitizeRichText('<p>hi</p>')).toThrow(RichTextError)
  })

  it('drops unknown attributes and unknown marks instead of storing them', () => {
    const out = sanitizeRichText({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { onclick: 'alert(1)', textAlign: 'center', style: 'x' },
          content: [{ type: 'text', text: 'x', marks: [{ type: 'bold' }, { type: 'fontFamily', attrs: { v: 'x' } }] }],
        },
      ],
    })
    expect(out.content[0].attrs).toEqual({ textAlign: 'center' })
    expect(out.content[0].content?.[0].marks).toEqual([{ type: 'bold' }])
  })

  it('drops javascript: links but keeps the text', () => {
    const out = sanitizeRichText({ type: 'doc', content: [para('click', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }])] })
    expect(out.content[0].content?.[0].marks).toBeUndefined()
    expect(out.content[0].content?.[0].text).toBe('click')
  })

  it('refuses media nodes without a valid uploaded mediaId', () => {
    expect(() => sanitizeRichText({ type: 'doc', content: [{ type: 'image', attrs: { src: 'https://x/y.png' } }] })).toThrow(/uploaded file/)
    expect(() => sanitizeRichText({ type: 'doc', content: [{ type: 'video', attrs: { mediaId: '../../etc' } }] })).toThrow(/uploaded file/)
  })

  it('bounds nesting depth', () => {
    let node: any = para('deep')
    for (let i = 0; i < RICH_TEXT_LIMITS.maxDepth + 2; i++) node = { type: 'blockquote', content: [node] }
    expect(() => sanitizeRichText({ type: 'doc', content: [node] })).toThrow(/too deeply/)
  })

  it('bounds total text', () => {
    const big = 'a'.repeat(RICH_TEXT_LIMITS.maxTextChars + 1)
    expect(() => sanitizeRichText({ type: 'doc', content: [para(big)] })).toThrow(/too much text/)
  })

  it('rejects an empty text node', () => {
    expect(() => sanitizeRichText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }] })).toThrow()
  })

  it('gives an empty document a single empty paragraph', () => {
    expect(sanitizeRichText({ type: 'doc', content: [] })).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
  })
})

describe('plain text helpers', () => {
  const doc = sanitizeRichText({
    type: 'doc',
    content: [para('Visible words here'), { type: 'counsellingNote', content: [para('secret facilitator note')] }, { type: 'image', attrs: { mediaId: MEDIA } }],
  })

  it('hides facilitator notes from the student text', () => {
    expect(richTextToPlainText(doc, 'student')).toBe('Visible words here')
    expect(richTextToPlainText(doc, 'author')).toContain('secret facilitator note')
  })

  it('computes reading time from student-visible words', () => {
    expect(readingMinutes(doc)).toBe(1)
    const long = docFromPlainText(Array.from({ length: 450 }, () => 'word').join(' '))
    expect(readingMinutes(long)).toBe(3)
    expect(readingMinutes(sanitizeRichText({ type: 'doc', content: [] }))).toBe(0)
  })

  it('lists referenced media', () => {
    expect(referencedMediaIds(doc)).toEqual([MEDIA])
  })

  it('counts words', () => {
    expect(countWords('  one two\nthree ')).toBe(3)
    expect(countWords('')).toBe(0)
  })
})

describe('docFromPlainText', () => {
  it('turns headings, bullets and paragraphs into valid rich text', () => {
    const doc = docFromPlainText('# Heading\n\nFirst paragraph\ncontinues.\n\n- one\n- two')
    expect(doc.content.map((n) => n.type)).toEqual(['heading', 'paragraph', 'bulletList'])
    expect(doc.content[1].content?.[0].text).toBe('First paragraph continues.')
    // It must survive the same sanitiser every write uses.
    expect(() => sanitizeRichText(doc)).not.toThrow()
  })
})

describe('richTextToHtml (export only)', () => {
  it('escapes text and never emits links as anchors', () => {
    const doc = sanitizeRichText({
      type: 'doc',
      content: [para('<script>alert(1)</script>', [{ type: 'link', attrs: { href: 'https://example.com' } }, { type: 'bold' }])],
    })
    const html = richTextToHtml(doc)
    expect(html).toBe('<p><strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong></p>')
    expect(html).not.toContain('<a')
  })

  it('omits facilitator notes unless asked, and media without a path', () => {
    const doc = sanitizeRichText({
      type: 'doc',
      content: [{ type: 'counsellingNote', content: [para('note')] }, { type: 'image', attrs: { mediaId: MEDIA, alt: 'x"y' } }],
    })
    expect(richTextToHtml(doc)).toBe('')
    const withAll = richTextToHtml(doc, { includeFacilitatorNotes: true, mediaPath: () => 'images/a.png' })
    expect(withAll).toContain('Facilitator note')
    expect(withAll).toContain('<img src="images/a.png" alt="x&quot;y">')
  })

  it('escapes every HTML-significant character', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  })
})
