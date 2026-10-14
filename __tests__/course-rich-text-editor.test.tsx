import { act, render, screen, waitFor } from '@testing-library/react'
import { RichTextEditor } from '@/components/course-builder/RichTextEditor'
import { sanitizeRichText } from '@/lib/course-builder/rich-text'

const COURSE = '11111111-1111-4111-8111-111111111111'

// jsdom has no layout engine; ProseMirror asks for rectangles when it scrolls
// the selection into view. Empty rectangles are the honest answer here.
beforeAll(() => {
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) })
  const rects = () => Object.assign([], { item: () => null })
  for (const proto of [Element.prototype, Range.prototype, Text.prototype as unknown as Element]) {
    ;(proto as any).getClientRects ??= rects
    ;(proto as any).getBoundingClientRect ??= rect
  }
  document.elementFromPoint ??= () => null
})

describe('RichTextEditor', () => {
  it('loads a stored lesson, offers the counselling blocks, and emits content the server accepts', async () => {
    const onChange = jest.fn()
    const value = sanitizeRichText({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Welcome' }] },
        { type: 'journalPrompt', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Write about today' }] }] },
      ],
    })
    render(<RichTextEditor value={value} onChange={onChange} courseId={COURSE} />)
    await waitFor(() => expect(screen.getByText('Write about today')).toBeInTheDocument())
    const select = screen.getByLabelText('Insert counselling block') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(
      expect.arrayContaining(['Reflection', 'Journal prompt', 'Facilitator note', 'Worksheet', 'Homework', 'Assignment', 'Learning objective', 'Callout'])
    )
    await act(async () => {
      select.value = 'reflectionBlock'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    const emitted = onChange.mock.calls.at(-1)[0]
    expect(emitted.content.some((n: { type: string }) => n.type === 'reflectionBlock')).toBe(true)
    // Whatever the editor emits must pass the server's allow-list unchanged in shape.
    expect(() => sanitizeRichText(emitted)).not.toThrow()
  })

  it('shows no toolbar when read-only', async () => {
    render(<RichTextEditor value={undefined} onChange={() => undefined} courseId={COURSE} readOnly />)
    await waitFor(() => expect(screen.queryByLabelText('Bold')).toBeNull())
  })
})
