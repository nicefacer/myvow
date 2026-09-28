import { render } from '@testing-library/react'
import { RichTextView } from '@/components/course-builder/RichTextView'
import { sanitizeRichText } from '@/lib/course-builder/rich-text'

const MEDIA = '3f1c2b4a-1111-4222-8333-444455556666'
const doc = sanitizeRichText({
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Top' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Visit our partner', marks: [{ type: 'link', attrs: { href: 'https://other-platform.example' } }, { type: 'bold' }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: '<img src=x onerror=alert(1)>' }] },
    { type: 'counsellingNote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Only for the coach' }] }] },
    { type: 'reflectionBlock', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Reflect' }] }] },
    { type: 'image', attrs: { mediaId: MEDIA, alt: 'Cover' } },
  ],
})

describe('RichTextView', () => {
  it('renders links as text only, never as anchors', () => {
    const { container, getByText } = render(<RichTextView doc={doc} />)
    expect(container.querySelector('a')).toBeNull()
    expect(getByText('Visit our partner').closest('strong')).not.toBeNull()
    expect(container.innerHTML).not.toContain('other-platform.example')
  })

  it('renders text as text, never as markup', () => {
    const { container } = render(<RichTextView doc={doc} />)
    expect(container.querySelectorAll('img')).toHaveLength(1)
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>')
  })

  it('hides facilitator notes from students and shows them to the author', () => {
    expect(render(<RichTextView doc={doc} />).container.textContent).not.toContain('Only for the coach')
    expect(render(<RichTextView doc={doc} audience="author" />).container.textContent).toContain('Only for the coach')
  })

  it('serves images through the access-checked media route', () => {
    const img = render(<RichTextView doc={doc} />).container.querySelector('img')
    expect(img?.getAttribute('src')).toBe(`/api/media/objects/${MEDIA}`)
    expect(img?.getAttribute('alt')).toBe('Cover')
  })

  it('keeps h1 for the page title', () => {
    const { container } = render(<RichTextView doc={doc} />)
    expect(container.querySelector('h1')).toBeNull()
    expect(container.querySelector('h2')?.textContent).toBe('Top')
  })

  it('labels counselling blocks', () => {
    const block = render(<RichTextView doc={doc} />).container.querySelector('.course-block--reflectionBlock')
    expect(block?.getAttribute('data-label')).toBe('Reflection')
  })

  it('renders nothing for an empty document', () => {
    expect(render(<RichTextView doc={null} />).container.innerHTML).toBe('')
  })
})
