import { render, screen } from '@testing-library/react'
import { SermonSources } from '@/components/chatrestore/SermonSources'

/**
 * The sermons an answer drew on, shown to the member.
 *
 * Attribution used to exist only inside the model's prose, where nothing
 * checked it and nothing displayed it as a source. A label reaching this
 * component has been narrowed to this turn's retrieval twice over -- the
 * schema enum and the verifier -- so it is rendered as given.
 */
describe('SermonSources', () => {
  it('renders nothing when the answer drew on no sermon', () => {
    const { container } = render(<SermonSources sources={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing when the field is absent, as on a scripted turn', () => {
    const { container } = render(<SermonSources sources={undefined} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('names each sermon it was given', () => {
    render(<SermonSources sources={['Covenant Love by Pastor Ade', 'Second Sermon']} />)
    expect(screen.getByText('Covenant Love by Pastor Ade')).toBeInTheDocument()
    expect(screen.getByText('Second Sermon')).toBeInTheDocument()
  })

  // The member should be able to tell their own church's preaching from the
  // assistant's own words -- that distinction is the whole point of citing it.
  it('says the teaching came from the member own church', () => {
    render(<SermonSources sources={['Covenant Love by Pastor Ade']} />)
    expect(screen.getByTestId('sermon-sources').textContent).toMatch(/church/i)
  })

  it('drops an entry that is not a string', () => {
    render(<SermonSources sources={[null as unknown as string, 'Covenant Love by Pastor Ade']} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })
})
